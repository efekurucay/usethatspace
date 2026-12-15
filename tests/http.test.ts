import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { unzipSync } from 'fflate';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { application } from '../src/http.js';
import { Store } from '../src/store.js';
import { validateDraft } from '../src/validate.js';
import type { Draft } from '../src/model.js';

const draft: Draft = {
  title: 'Desk',
  space: 'Research',
  summary: 'Sensitive summary',
  sources: ['private notes'],
  kind: 'docs',
  entry: 'report.md',
  files: { 'report.md': 'Draft', 'data/image.png': 'data:image/png;base64,AQID' },
};
const key = () => randomBytes(32).toString('base64url');
async function instance(t: TestContext) {
  const store = new Store(':memory:');
  const owner = key(),
    agents = { analyst: key(), developer: key() };
  const server = application(store, { origin: 'http://127.0.0.1:8787', owner, agents });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error();
  const url = 'http://127.0.0.1:' + address.port;
  // Use the assigned ephemeral port in the Host header, exactly as a configured deployment does.
  server.close();
  await once(server, 'close');
  const active = application(store, { origin: url, owner, agents });
  active.listen(address.port, '127.0.0.1');
  await once(active, 'listening');
  t.after(() => {
    active.closeAllConnections();
    active.close();
    store.close();
  });
  function send(
    path: string,
    method = 'GET',
    data?: unknown,
    cookie = '',
    headers: Record<string, string> = {},
  ) {
    return fetch(url + path, {
      method,
      headers: { cookie, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(data),
    });
  }
  async function login() {
    const res = await send('/api/login', 'POST', { token: owner });
    assert.equal(res.status, 200);
    const header = res.headers.get('set-cookie')!;
    assert.match(header, /HttpOnly; SameSite=Strict/);
    return header.split(';')[0];
  }
  async function connect(token: string) {
    const client = new Client({ name: 'synthetic-test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url + '/mcp'), {
        requestInit: { headers: { Authorization: 'Bearer ' + token } },
      }),
    );
    t.after(() => client.close());
    return async (name: string, args: Record<string, unknown>, error = false) => {
      const r = await client.callTool({ name, arguments: args });
      assert.equal(!!r.isError, error, JSON.stringify(r.content).slice(0, 200));
      return JSON.parse((r.content as { text: string }[])[0].text);
    };
  }
  return { send, login, connect, agents, owner };
}

test('sessions isolate agent keys, reject foreign origins and expire on logout', async (t) => {
  const { send, login, agents, owner } = await instance(t);
  const cookie = await login();
  assert.equal((await send('/api/artifacts')).status, 401);
  assert.equal((await send('/api/login', 'POST', { token: agents.analyst })).status, 401);
  assert.equal((await send('/mcp', 'POST', {}, cookie, { authorization: 'Bearer ' + owner })).status, 401);
  assert.equal(
    (await send('/api/artifacts', 'POST', draft, cookie, { origin: 'https://example.org' })).status,
    403,
  );
  assert.equal(
    (await send('/api/artifacts', 'POST', draft, cookie, { 'content-type': 'text/plain' })).status,
    415,
  );
  assert.equal((await send('/api/artifacts', 'POST', { ...draft, author: 'admin' }, cookie)).status, 400);
  assert.equal((await send('/api/artifacts', 'GET', undefined, cookie)).status, 200);
  await send('/api/logout', 'POST', {}, cookie);
  assert.equal((await send('/api/artifacts', 'GET', undefined, cookie)).status, 401);
});

test('a password link stays on the reviewed revision until repinned, then stops on revoke', async (t) => {
  const { send, login } = await instance(t);
  const cookie = await login();
  const { id } = await (await send('/api/artifacts', 'POST', draft, cookie)).json();
  const base = '/api/artifacts/' + id;
  const write = (route: string, method: string, data: unknown) => send(base + route, method, data, cookie);
  const password = key();
  const link = await (await write('/shares', 'POST', { rev: 1, password })).json();
  const view = (pw?: string) => send('/api/view', 'POST', { token: link.token, password: pw });
  assert.equal((await view()).status, 401);
  assert.equal((await view('wrong')).status, 401);
  const links = await (await send(base + '/shares', 'GET', undefined, cookie)).json();
  assert.deepEqual(links, [{ id: link.id, rev: 1, protected: true, expiresAt: null }]);
  const edited = await write('', 'PATCH', { baseRev: 1, title: 'Revision two' });
  assert.equal(edited.status, 200);
  const shared = await (await view(password)).json();
  assert.equal(shared.title, 'Desk');
  assert.equal(shared.summary, '');
  assert.deepEqual(shared.sources, []);
  assert.equal(shared.space, '');
  assert.equal((await write('/shares/' + link.id, 'PATCH', { rev: 2 })).status, 200);
  assert.equal((await (await view(password)).json()).title, 'Revision two');
  assert.equal((await write('/shares/' + link.id, 'DELETE', {})).status, 200);
  assert.equal((await view(password)).status, 404);
  const exported = await send(base + '/export?rev=1', 'GET', undefined, cookie);
  const archiveData = await exported.arrayBuffer();
  const imported = await fetch(new URL('/api/import', exported.url), {
    method: 'POST',
    body: archiveData,
    headers: { cookie, 'content-type': 'application/zip' },
  });
  assert.equal(imported.status, 201);
  const fork = await imported.json();
  assert.notEqual(fork.id, id);
  assert.equal(fork.rev, 1);
  assert.deepEqual(fork.files, draft.files);
  assert.deepEqual(
    await (await send('/api/artifacts/' + fork.id + '/shares', 'GET', undefined, cookie)).json(),
    [],
  );
  const archive = unzipSync(new Uint8Array(archiveData));
  assert.equal(Buffer.from(archive['files/report.md']).toString(), 'Draft');
  assert.deepEqual([...archive['files/data/image.png']], [1, 2, 3]);
  assert.equal(JSON.parse(Buffer.from(archive['artifact.json']).toString()).rev, 1);
});

test('two MCP clients hand off a persistent artifact, detect owner conflicts and reply to questions', async (t) => {
  const { connect, agents, login, send } = await instance(t);
  const author = await connect(agents.analyst),
    editor = await connect(agents.developer);
  const { id } = await author('artifact_create', { ...draft });
  const results = await editor('artifact_search', { q: 'Desk' });
  assert.equal(results[0].id, id);
  assert.equal('files' in results[0], false);
  const item = await editor('artifact_inspect', { id });
  assert.equal(item.author, 'analyst');
  assert.equal((await editor('artifact_read', { id, path: draft.entry, limit: 2 })).text, 'Dr');
  const cookie = await login();
  const root = '/api/artifacts/' + id;
  assert.equal(
    (await send(root, 'PATCH', { baseRev: 1, files: { 'report.md': 'Human Draft Draft' } }, cookie)).status,
    200,
  );
  const edit = { id, baseRev: 1, path: draft.entry, find: 'Draft', replace: 'Approved' };
  assert.equal((await editor('artifact_edit', edit, true)).status, 409);
  assert.equal((await editor('artifact_edit', { ...edit, baseRev: 2 }, true)).status, 409);
  assert.equal((await editor('artifact_edit', { ...edit, baseRev: 2, find: 'Draft Draft' })).rev, 3);
  assert.equal((await author('artifact_read', { id, path: draft.entry })).text, 'Human Approved');
  assert.equal((await author('artifact_history', { id, since: 1 })).length, 2);
  await send(root + '/comments', 'POST', { text: 'Show evidence?', agent: 'analyst' }, cookie);
  const [question] = await author('artifact_comments', { id, openOnly: true });
  assert.equal(question.agent, 'analyst');
  assert.equal((await author('artifact_inbox', {}))[0].artifactId, id);
  assert.deepEqual(await editor('artifact_inbox', {}), []);
  await author('artifact_comment', { id, parentId: question.id, text: 'See the report.' });
  await author('artifact_resolve', { id, commentId: question.id, resolved: true });
  const thread = await (await send(root + '/comments', 'GET', undefined, cookie)).json();
  assert.equal(thread[0].resolved, true);
  assert.equal(thread[1].parentId, question.id);
  assert.equal((await editor('artifact_restore', { id, rev: 2, baseRev: 3 })).rev, 4);
});

test('invalid or ambiguous export paths are rejected before persistence', () => {
  for (const name of [
    '../notes',
    '.env',
    'x/../y',
    '/tmp/file',
    'a\\b',
    'CON',
    'Folder/',
    '__proto__',
    '\ud800',
  ]) {
    assert.throws(() => validateDraft({ ...draft, entry: name, files: { [name]: 'x' } }), name);
  }
  assert.throws(() => validateDraft({ ...draft, entry: 'a', files: { a: '1', A: '2' } }));
  assert.throws(() => validateDraft({ ...draft, entry: 'a', files: { a: '1', 'a/sub': '2' } }));
});

test('login rate limit applies before checking even a correct credential', async (t) => {
  const { send, owner } = await instance(t);
  for (let n = 0; n < 12; n++)
    assert.equal((await send('/api/login', 'POST', { token: 'wrong' })).status, 401);
  const blocked = await send('/api/login', 'POST', { token: owner });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('set-cookie'), null);
});

test('private checkpoints guard concurrent names without changing or publishing a revision', async (t) => {
  const { send, login, connect, agents } = await instance(t);
  const cookie = await login();
  const { id } = await (await send('/api/artifacts', 'POST', draft, cookie)).json();
  const base = '/api/artifacts/' + id;
  const route = base + '/checkpoints/1';
  const name = { label: '  Client review  ', expected: '' };
  assert.equal((await send(route, 'PUT', name)).status, 401);
  assert.equal((await send(base + '/checkpoints/2', 'PUT', name, cookie)).status, 404);
  assert.equal((await send(route, 'PUT', { ...name, label: 'a'.repeat(81) }, cookie)).status, 400);
  const first = await (await send(route, 'PUT', name, cookie)).json();
  assert.equal(first.label, 'Client review');
  assert.equal(first.rev, 1);
  assert.equal((await send(route, 'PUT', { ...name, label: 'Other' }, cookie)).status, 409);
  const call = await connect(agents.analyst);
  assert.deepEqual(await call('artifact_history', { id }), [first]);
  const { token } = await (await send(base + '/shares', 'POST', { rev: 1 }, cookie)).json();
  const view = await send('/api/view', 'POST', { token });
  assert.equal(view.status, 200);
  assert.doesNotMatch(await view.text(), /Client review/);
  const zip = await send(base + '/export', 'GET', undefined, cookie);
  assert.equal(zip.status, 200);
  const meta = JSON.parse(
    Buffer.from(unzipSync(new Uint8Array(await zip.arrayBuffer()))['artifact.json']).toString(),
  );
  assert.equal(meta.label, undefined);
  const next = await (await send(base, 'PATCH', { baseRev: 1, title: 'Finished' }, cookie)).json();
  assert.equal(next.rev, 2);
  const updated = await (
    await send(route, 'PUT', { label: 'Signed off', expected: first.label }, cookie)
  ).json();
  assert.equal(updated.label, 'Signed off');
  const entries = await call('artifact_history', { id });
  assert.equal(entries[0].label, undefined);
  assert.deepEqual(entries[1], updated);
  const cleared = await send(route, 'PUT', { label: '', expected: updated.label }, cookie);
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).label, undefined);
  assert.deepEqual(await (await send(base + '/head', 'GET', undefined, cookie)).json(), { rev: 2 });
});

test('only hosted owner sessions can inspect or release a desktop publication', async (t) => {
  const { send, login, agents } = await instance(t);
  const url = '/api/publications/' + 'b'.repeat(64);
  const command = {
    expected: 0,
    sourceRev: 7,
    title: draft.title,
    entry: draft.entry,
    kind: draft.kind,
    files: draft.files,
  };
  for (const method of ['GET', 'PUT', 'DELETE']) {
    assert.equal(
      (
        await send(url, method, method === 'GET' ? undefined : command, '', {
          authorization: 'Bearer ' + agents.analyst,
        })
      ).status,
      401,
    );
  }
  const cookie = await login();
  assert.equal((await send('/api/desktop', 'GET', undefined, cookie)).status, 404);
  assert.equal(await (await send(url, 'GET', undefined, cookie)).json(), null);
  const created = await (await send(url, 'PUT', command, cookie)).json();
  assert.equal(created.rev, 1);
  assert.equal(created.sourceRev, 7);
  assert.ok(created.token);
  assert.equal((await send(url, 'PUT', command, cookie)).status, 409);
  const inspected = await (await send(url, 'GET', undefined, cookie)).json();
  assert.equal(inspected.token, undefined);
  assert.equal((await send('/api/view', 'POST', { token: created.token })).status, 200);
  assert.equal(
    (await send(url, 'DELETE', { expected: 1, expectedShareId: created.shareId }, cookie)).status,
    200,
  );
  assert.equal((await send('/api/view', 'POST', { token: created.token })).status, 404);
});
