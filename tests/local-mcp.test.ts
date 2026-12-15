import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Store } from '../src/store.js';

const entry = ['--import', 'tsx', fileURLToPath(new URL('../src/local-mcp.ts', import.meta.url))];

function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'space-local-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return join(base, 'Local workspace');
}

async function connect(directory: string, agent?: string) {
  const client = new Client({ name: 'local-test', version: '1' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: agent ? [...entry, '--agent', agent] : entry,
    env: { UTS_LOCAL_DIR: directory },
    stderr: 'pipe',
  });
  await client.connect(transport);
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name: 'artifact_' + name, arguments: args });
    const data = JSON.parse((result.content as { text: string }[])[0].text);
    return { failed: !!result.isError, data };
  }
  return { client, call };
}

test('two local MCP processes share desktop revisions without a GUI or HTTP service', async (t) => {
  const directory = fixture(t);
  const file = join(directory, 'workspace.sqlite');
  const writer = await connect(directory);
  try {
    const names = (await writer.client.listTools()).tools.map((tool) => tool.name);
    assert.ok(names.includes('artifact_create'));
    assert.ok(names.includes('sheet_edit'));
    assert.ok(!names.some((name) => /publish|share/.test(name)));
    const initial = await writer.call('create', {
      title: 'Local draft',
      kind: 'docs',
      entry: 'notes.md',
      files: { 'notes.md': 'A draft' },
    });
    assert.equal(initial.failed, false);
    const { id, url, author } = initial.data;
    assert.equal(author, 'default');
    assert.equal(url, 'usethatspace://local/a/' + id);
    if (process.platform !== 'win32') {
      assert.equal(statSync(directory).mode & 0o777, 0o700);
      assert.equal(statSync(file).mode & 0o777, 0o600);
    }
    const editor = await connect(directory, 'Editor');
    const desktop = new Store(file);
    try {
      const found = await editor.call('search', { q: 'local' });
      assert.equal(found.data[0].id, id);
      assert.equal(found.data[0].files, undefined);
      const edit = { id, path: 'notes.md', baseRev: 1, find: 'draft' };
      const outcomes = await Promise.all([
        writer.call('edit', { ...edit, replace: 'report' }),
        editor.call('edit', { ...edit, replace: 'brief' }),
      ]);
      assert.equal(outcomes.filter((result) => result.failed).length, 1);
      assert.equal(outcomes.find((result) => result.failed)!.data.status, 409);
      const saved = desktop.get(id);
      assert.equal(saved.rev, 2);
      assert.equal(saved.files['notes.md'], outcomes[0].failed ? 'A brief' : 'A report');
      desktop.update(id, 2, { title: 'Owner edit' }, 'owner');
      const stale = await editor.call('update', { id, baseRev: 2, patch: { title: 'Overwrite' } });
      assert.equal(stale.data.status, 409);
      const updated = await editor.call('update', { id, baseRev: 3, patch: { summary: 'For review' } });
      assert.equal(updated.data.author, 'editor');
      assert.equal(updated.data.title, 'Owner edit');
      assert.equal(updated.data.rev, 4);
    } finally {
      desktop.close();
      await editor.client.close();
    }
  } finally {
    await writer.client.close();
  }
  const reopened = new Store(file);
  try {
    assert.equal(reopened.list({})[0].rev, 4);
  } finally {
    reopened.close();
  }
});

test('local MCP rejects an impersonated owner or relative override before database creation', (t) => {
  const directory = fixture(t);
  for (const name of ['Owner', ' owner ', '', '--other']) {
    const result = spawnSync(process.execPath, [...entry, '--agent', name], {
      env: { ...process.env, UTS_LOCAL_DIR: directory },
      encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Expected --agent/);
  }
  assert.equal(existsSync(directory), false);
  const relative = spawnSync(process.execPath, entry, {
    env: { ...process.env, UTS_LOCAL_DIR: 'relative' },
    encoding: 'utf8',
  });
  assert.equal(relative.status, 1);
  assert.match(relative.stderr, /absolute directory/);
});

test('local MCP exits on stdin EOF even with a long inbox wait', (t) => {
  const directory = fixture(t);
  const request = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'artifact_inbox', arguments: { waitSeconds: 25 } },
  });
  const result = spawnSync(process.execPath, entry, {
    env: { ...process.env, UTS_LOCAL_DIR: directory },
    input: request + '\n',
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.ok(existsSync(join(directory, 'workspace.sqlite')));
});
