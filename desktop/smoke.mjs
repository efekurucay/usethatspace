import { _electron as electron, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { application } from '../dist/http.js';
import { Store } from '../dist/store.js';
import { unpack } from '../dist/import.js';

const root = dirname(fileURLToPath(import.meta.url));
const name = 'Use That Space';
const folder = join(root, 'dist', 'packages', name + '-' + process.platform + '-' + process.arch);
const mac = process.platform === 'darwin';
const base = mac ? join(folder, name + '.app', 'Contents') : folder;
const executablePath = mac
  ? join(base, 'MacOS', name)
  : join(base, name + (process.platform === 'win32' ? '.exe' : ''));
const script = join(base, mac ? 'Resources' : 'resources', 'app.asar', 'src', 'local-mcp.js');
const testDir = mkdtempSync(join(tmpdir(), 'use-that-space-'));
const env = { ELECTRON_RUN_AS_NODE: '1', UTS_LOCAL_DIR: testDir };
const config = { command: executablePath, args: [script, '--agent', 'default'], env };
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function createOffline(clientConfig) {
  const client = new Client({ name: 'packaged-test', version: '1' });
  const transport = new StdioClientTransport({ ...clientConfig, stderr: 'inherit' });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert(tools.some((t) => t.name === 'artifact_edit'));
    assert(!tools.some((t) => /publication|publish|share/.test(t.name)));
    const created = await client.callTool({
      name: 'artifact_create',
      arguments: {
        title: 'Example',
        kind: 'docs',
        entry: 'doc.md',
        summary: 'Private notes',
        sources: ['Private source'],
        files: { 'doc.md': '# Hello from MCP', 'data.csv': 'Q,Total\nQ1,10' },
      },
    });
    assert(!created.isError);
    const { url } = JSON.parse(created.content[0].text);
    assert.match(url, /^usethatspace:\/\/local\/a\//);
    console.log('Packaged MCP created a local document without the desktop window.');
    return url;
  } finally {
    await client.close();
  }
}

async function run(link) {
  const store = new Store(':memory:');
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  probe.close();
  await once(probe, 'close');
  const origin = 'http://127.0.0.1:' + port;
  const owner = randomBytes(32).toString('hex');
  const server = application(store, { origin, owner, agents: {} });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  let app;
  const launch = () =>
    electron.launch({ executablePath, env: { ...process.env, UTS_LOCAL_DIR: testDir }, timeout: 20000 });
  try {
    app = await launch();
    const page = await app.firstWindow();
    page.setDefaultTimeout(8000);
    await expect(button(page, 'On this device')).toBeVisible();
    await page.screenshot({ path: join(root, 'dist', 'welcome.png'), scale: 'css' });
    const localOrigin = new URL(page.url()).origin;
    assert.equal((await fetch(localOrigin + '/api/artifacts')).status, 401);
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined');
    await button(page, 'Connect to a server').click();
    await page.getByLabel('Server URL').fill(origin);
    const opening = app.waitForEvent('window', { timeout: 10000 });
    await button(page, 'Save and open').click();
    const remote = await opening;
    remote.setDefaultTimeout(8000);
    await remote.getByLabel('Owner token').fill(owner);
    await button(remote, 'Sign in').click();
    await expect(remote.getByRole('heading', { name: 'Library' })).toBeVisible();
    await page.bringToFront();
    await button(page, 'On this device').click();
    await button(page, 'Connect an agent').click();
    const snippet = JSON.parse(await page.locator('.mcp-config').innerText());
    assert.deepEqual(snippet.mcpServers.space, config);
    await button(page, 'Close').click();
    await button(page, 'Open by ID').click();
    await page.getByLabel('Artifact ID or local link').fill(link);
    await button(page, 'Open artifact').click();
    await expect(page.getByRole('heading', { name: 'Hello from MCP' })).toBeVisible();
    assert.equal(store.list({}).length, 0);
    const archive = join(testDir, 'export.zip');
    await app.evaluate(({ BrowserWindow }, dest) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('/a/'));
      win.webContents.session.once('will-download', (_event, item) => item.setSavePath(dest));
    }, archive);
    await button(page, 'Export ZIP').click();
    await expect
      .poll(() => {
        try {
          return unpack(readFileSync(archive)).summary;
        } catch {
          return undefined;
        }
      })
      .toBe('Private notes');
    await button(page, 'Publish').click();
    await button(page, 'Check server').click();
    await button(page, 'Publish revision').click();
    assert.equal(store.list({}).length, 0);
    await button(page, 'Confirm publish').click();
    const field = page.getByLabel('Published URL');
    await expect(field).toBeVisible();
    const published = new URL(await field.inputValue());
    assert.equal(published.origin, origin);
    const reader = () =>
      fetch(origin + '/api/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: published.hash.slice(1) }),
      });
    const first = await (await reader()).json();
    assert.equal(first.title, 'Example');
    assert.equal(first.summary, '');
    assert.deepEqual(first.sources, []);
    await button(page, 'Done').click();
    await page.getByLabel('Artifact title').fill('Edited example');
    await button(page, 'Save').click();
    await expect(page.getByText('Saved · r2')).toBeVisible();
    assert.equal((await (await reader()).json()).title, 'Example');
    await button(page, 'Publish').click();
    await button(page, 'Check server').click();
    await button(page, 'Update link').click();
    await button(page, 'Confirm update').click();
    await expect(page.getByRole('dialog')).toContainText('Local r2');
    assert.equal((await (await reader()).json()).title, 'Edited example');
    await button(page, 'Revoke link').click();
    await button(page, 'Confirm revoke').click();
    await expect(page.getByRole('dialog')).toContainText('Link revoked');
    assert.equal((await reader()).status, 404);
    assert.equal(store.list({}).length, 1);
    await button(page, 'Close').click();
    await button(page, 'Back to library').click();
    await button(page, 'New artifact').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Web app' }).click();
    await button(page, 'Create artifact').click();
    const frame = page.frameLocator('iframe');
    await expect(frame.getByRole('button')).toBeVisible();
    await frame.getByRole('button').press('Enter');
    await expect(frame.locator('#note')).toHaveText('What do you want to explore?');
    assert.equal(await frame.locator('body').evaluate(() => self.origin), 'null');
    await app.close();
    app = undefined;
    assert(!readFileSync(join(testDir, 'workspaces.json'), 'utf8').includes(owner));
    app = await launch();
    const library = await app.firstWindow();
    await expect(library.getByRole('heading', { name: 'Library' })).toBeVisible();
    await expect(library.getByText('Edited example', { exact: true }).first()).toBeVisible();
    console.log(
      'Verified local isolation, export, remote sign-in, publish, repin, revoke, HTML and restart.',
    );
  } finally {
    if (app) await app.close();
    server.closeAllConnections();
    server.close();
    store.close();
  }
}
try {
  const url = await createOffline(config);
  if (!process.argv.includes('--stdio-only')) await run(url);
} finally {
  rmSync(testDir, { recursive: true, force: true, maxRetries: 5 });
}
