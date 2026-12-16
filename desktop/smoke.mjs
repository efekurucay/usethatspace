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

async function checkApiPermission(app, page, frame) {
  await app.evaluate(({ BrowserWindow }, url) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url);
    win.webContents.session.protocol.handle('https', (request) => {
      const privateHeaders = ['authorization', 'cookie', 'referer'].some((key) => request.headers.has(key));
      return Response.json(
        { method: request.method, privateHeaders },
        { headers: { 'Access-Control-Allow-Origin': '*' } },
      );
    });
  }, page.url());
  const trigger = frame.getByRole('button');
  await trigger.evaluate((element) => {
    element.onclick = async () => {
      const result = await window.space.request({ url: 'https://api.example.org/forecast' });
      element.textContent = result.privateHeaders ? 'Unexpected credentials' : result.method;
    };
  });
  await trigger.click();
  await button(page, 'Allow once').click();
  await expect(trigger).toHaveText('GET');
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
    await expect(button(page, 'Copy setup prompt')).toBeVisible();
    await page.getByText('I have a server URL', { exact: true }).click();
    await page.getByLabel('Server URL').fill(origin);
    const opening = app.waitForEvent('window', { timeout: 10000 });
    await button(page, 'Save and open').click();
    const remote = await opening;
    remote.setDefaultTimeout(8000);
    await remote.getByLabel('Owner token').fill(owner);
    await button(remote, 'Sign in').click();
    await expect(remote.getByRole('heading', { name: 'Library' })).toBeVisible();
    await button(remote, 'On this device').click();
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
    const switchTo = (id) =>
      app.evaluate(({ Menu }, id) => {
        const item = Menu.getApplicationMenu().getMenuItemById(id);
        item.click();
        return item.accelerator;
      }, id);
    assert.equal(await switchTo('local-library'), 'CmdOrCtrl+1');
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
    assert.equal(await switchTo('server-0'), 'CmdOrCtrl+2');
    await expect.poll(() => remote.evaluate(() => document.hasFocus())).toBe(true);
    await switchTo('local-library');
    assert.equal(app.windows().length, 2);
    await button(page, 'On this device').click();
    await button(page, 'Connect an agent').click();
    await page.getByText('Preview prompt', { exact: true }).click();
    const prompt = await page.locator('.prompt-preview pre').innerText();
    await page.getByText('MCP configuration', { exact: true }).click();
    const raw = await page.locator('.mcp-config').innerText();
    assert(prompt.endsWith(raw));
    const snippet = JSON.parse(raw);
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
    const readerPassword = randomBytes(24).toString('hex');
    await page.getByLabel('Password (optional)').fill(readerPassword);
    await page.getByLabel('Expires (optional, local time)').fill('2099-12-01T12:30');
    await button(page, 'Publish revision').click();
    assert.equal(store.list({}).length, 0);
    await button(page, 'Confirm publish').click();
    const field = page.getByLabel('Published URL');
    await expect(field).toBeVisible();
    const published = new URL(await field.inputValue());
    assert.equal(published.origin, origin);
    assert.match(published.pathname, /^\/s\/[a-f0-9-]{36}$/);
    assert.equal((await fetch(origin + published.pathname + '/cover.jpg')).status, 404);
    const reader = (password) =>
      fetch(origin + '/api/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: published.hash.slice(1), password }),
      });
    assert.equal((await reader()).status, 401);
    const first = await (await reader(readerPassword)).json();
    assert.equal(first.title, 'Example');
    assert.equal(first.summary, '');
    assert.deepEqual(first.sources, []);
    await button(page, 'Done').click();
    await expect(page.locator('.studio-header .published-badge')).toHaveText('Published r1');
    await page.getByLabel('Artifact title').fill('Edited example');
    await button(page, 'Save').click();
    await expect(page.getByText('Saved · r2')).toBeVisible();
    await expect(page.locator('.studio-header .published-badge')).toContainText('Draft');
    assert.equal((await (await reader(readerPassword)).json()).title, 'Example');
    await button(page, 'Publish').click();
    await button(page, 'Check server').click();
    await button(page, 'Update link').click();
    await button(page, 'Confirm update').click();
    await expect(page.getByRole('dialog')).toContainText('Local r2');
    assert.equal((await reader()).status, 401);
    assert.equal((await (await reader(readerPassword)).json()).title, 'Edited example');
    await button(page, 'Edit access').click();
    await page.getByLabel('Remove password').check();
    await page.getByLabel('Expires (optional, local time)').fill('');
    await button(page, 'Review access').click();
    await button(page, 'Confirm access').click();
    await expect(page.getByRole('dialog')).toContainText('Updated access');
    assert.equal((await (await reader()).json()).title, 'Edited example');
    await button(page, 'Revoke link').click();
    await button(page, 'Confirm revoke').click();
    await expect(page.getByRole('dialog')).toContainText('Link revoked');
    await expect(page.locator('.published-badge')).toHaveCount(0);
    assert.equal((await reader()).status, 404);
    assert.equal(store.list({}).length, 1);
    await button(page, 'Close').click();
    await button(page, 'Back to library').click();
    await button(page, 'New artifact').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Poll' }).click();
    await button(page, 'Create artifact').click();
    await button(page, 'Publish').click();
    await button(page, 'Check server').click();
    await page.getByLabel('Customize link preview').check();
    await page.getByLabel('Preview title').fill('Choose a time');
    await expect(page.getByRole('img', { name: 'Link cover' })).toBeVisible();
    await button(page, 'Publish revision').click();
    await button(page, 'Confirm publish').click();
    const pollUrl = new URL(await field.inputValue());
    const token = pollUrl.hash.slice(1);
    const pageHtml = await (await fetch(origin + pollUrl.pathname)).text();
    assert.match(pageHtml, /property="og:title" content="Choose a time"/);
    assert.ok(!pageHtml.includes(token));
    assert.equal((await fetch(origin + pollUrl.pathname + '/cover.jpg')).status, 200);
    const submit = async (route, method, data) => {
      const response = await fetch(origin + route, {
        method,
        headers: { 'content-type': 'application/json', origin },
        body: JSON.stringify(data),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.equal((await submit('/api/view', 'POST', { token })).responseProof, undefined);
    await button(page, 'Start collecting').click();
    await expect(button(page, 'Close responses')).toBeVisible();
    const { responseProof: proof } = await submit('/api/view', 'POST', { token });
    const answer = await submit('/api/responses', 'PUT', {
      token,
      proof,
      participant: randomBytes(32).toString('hex'),
      vote: { expected: 0, choices: [1] },
    });
    assert.equal(answer.results, undefined);
    await button(page, 'Refresh').click();
    await expect(page.getByText('1 response · Open', { exact: true })).toBeVisible();
    await button(page, 'Close responses').click();
    await expect(button(page, 'Reopen responses')).toBeVisible();
    await button(page, 'Done').click();
    await button(page, 'Back to library').click();
    await button(page, 'New artifact').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Web app' }).click();
    await button(page, 'Create artifact').click();
    const frame = page.frameLocator('iframe');
    await expect(frame.getByRole('button')).toBeVisible();
    await frame.getByRole('button').press('Enter');
    await expect(frame.locator('#note')).toHaveText('What do you want to explore?');
    assert.equal(await frame.locator('body').evaluate(() => self.origin), 'null');
    await checkApiPermission(app, page, frame);
    await button(page, 'Source').click();
    await button(page, 'New file').click();
    await page.getByRole('button', { name: /Add React starter/ }).click();
    await button(page, 'Preview').click();
    await button(page, 'Save').click();
    await expect(page.getByText('Saved · r2')).toBeVisible();
    const counterId = new URL(page.url()).pathname.split('/').pop();
    await button(frame, 'Load saved count').click();
    await button(page, 'Allow for this preview').click();
    await expect(frame.getByRole('status')).toHaveText('Count loaded.');
    await button(frame, 'Add one').click();
    await button(frame, 'Save count').click();
    await expect(frame.getByRole('status')).toHaveText('Count saved.');
    await app.close();
    app = undefined;
    assert(!readFileSync(join(testDir, 'workspaces.json'), 'utf8').includes(owner));
    app = await launch();
    const library = await app.firstWindow();
    await expect(library.getByRole('heading', { name: 'Library' })).toBeVisible();
    await expect(library.getByText('Edited example', { exact: true }).first()).toBeVisible();
    await expect(library.locator('.published-badge')).toHaveCount(1);
    await button(library, 'Open by ID').click();
    await library.getByLabel('Artifact ID or local link').fill(counterId);
    await button(library, 'Open artifact').click();
    const counter = library.frameLocator('iframe');
    await button(counter, 'Load saved count').click();
    await button(library, 'Allow for this preview').click();
    await expect(counter.getByRole('heading')).toHaveText('1');
    await button(library, 'Back to library').click();
    await button(library, 'New artifact').click();
    await library.getByRole('dialog').getByRole('button', { name: 'Whiteboard' }).click();
    await button(library, 'Create artifact').click();
    const canvas = library.locator('.uts-board canvas.interactive');
    await expect(canvas).toBeVisible();
    await expect(button(library, 'Save')).toBeDisabled();
    await library.getByTestId('toolbar-rectangle').click({ force: true });
    const bounds = await canvas.boundingBox();
    await library.mouse.move(bounds.x + 260, bounds.y + 111);
    await library.mouse.down();
    await library.mouse.move(bounds.x + 405, bounds.y + 178, { steps: 10 });
    await library.mouse.up();
    await button(library, 'Save').click();
    await expect(library.getByText('Saved · r2')).toBeVisible();
    console.log(
      'Verified hosted responses, Excalidraw editing, local isolation, export, remote sign-in, link controls, API consent and React storage across restart.',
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
