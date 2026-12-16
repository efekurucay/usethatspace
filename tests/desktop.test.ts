import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer, type Server } from 'node:http';
import { digest, secret } from '../src/access.js';
import { type DesktopHost, desktopRoutes } from '../src/desktop.js';
import { application } from '../src/http.js';
import { Problem } from '../src/model.js';
import { Store } from '../src/store.js';
import { Credentials, signIn } from '../desktop/credentials.js';

async function listen(t: TestContext, server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing test address');
  return 'http://127.0.0.1:' + address.port;
}

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'workspace-'));
  const store = new Store(':memory:');
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const opened: string[] = [];
  const host: DesktopHost = {
    mcp: { command: 'test', args: [] },
    open: async (addr) => {
      opened.push(addr);
    },
    forget: () => {},
    cookie: async () => undefined,
  };
  const routes = desktopRoutes(store, directory, host);
  return { store, host, directory, opened, routes };
}

test('desktop requires its private window and never serves local grants or HTTP MCP', async (t) => {
  const { store, routes } = fixture(t);
  const owner = secret();
  const origin = await listen(
    t,
    application(store, { origin: 'http://127.0.0.1', owner, agents: {}, desktop: routes }),
  );
  const headers = { authorization: 'Bearer ' + owner, origin, 'content-type': 'application/json' };
  const post = (url: string, params: Record<string, string>) =>
    fetch(origin + url, { method: 'POST', headers: params, body: '{}' });
  for (const path of ['/', '/api/session', '/api/artifacts', '/api/desktop']) {
    assert.equal((await fetch(origin + path)).status, 401);
  }
  assert.deepEqual(await (await fetch(origin + '/api/session', { headers })).json(), {
    authenticated: true,
    desktop: true,
  });
  assert.equal((await post('/api/desktop/start', { ...headers, origin: 'null' })).status, 403);
  assert.equal((await post('/api/desktop/start', { authorization: headers.authorization })).status, 403);
  assert.equal((await post('/api/desktop/start', headers)).status, 200);
  const preview = '/s/' + randomUUID();
  for (const path of [preview, preview + '/cover.jpg']) {
    assert.equal((await fetch(origin + path)).status, 401);
    assert.equal((await fetch(origin + path, { headers })).status, 404);
  }
  for (const path of [
    '/mcp',
    '/api/view',
    '/api/responses',
    '/api/artifacts/x/responses/y',
    '/api/login',
    '/api/artifacts/x/shares',
    '/api/publications/' + 'a'.repeat(64),
  ]) {
    assert.equal((await post(path, headers)).status, 404);
  }
});

test('profiles remember the local choice and canonical address only', async (t) => {
  const { store, directory, host, opened, routes } = fixture(t);
  await routes('/api/desktop/start', 'POST', {});
  const save = (origin: string) => routes('/api/desktop/servers', 'POST', { origin });
  for (const address of [
    'file:///tmp',
    'http://example.org',
    'https://name@example.org',
    'https://example.org/path',
    'https://example.org?q=x',
    'https://example.org/#x',
    'https://example.org\\else',
  ]) {
    await assert.rejects(() => save(address));
  }
  await save('https://EXAMPLE.org:443/');
  await save('https://example.org');
  const next = desktopRoutes(store, directory, host);
  const profile = { origin: 'https://example.org' };
  const config = JSON.parse(readFileSync(join(directory, 'workspaces.json'), 'utf8'));
  assert.deepEqual(config, { started: true, servers: [profile.origin] });
  assert.equal(opened.length, 0);
  await next('/api/desktop/open', 'POST', profile);
  assert.deepEqual(opened, [profile.origin]);
  await next('/api/desktop/servers', 'DELETE', profile);
  await assert.rejects(() => next('/api/desktop/open', 'POST', profile), Problem);
});

test('remembering requires a saved HTTPS origin and never returns or persists a plaintext token', async (t) => {
  const { routes, host, directory } = fixture(t);
  const origin = 'https://example.org';
  const token = secret();
  let saved = '';
  host.keychain = {
    has: (target) => saved === target,
    async remember(target, input) {
      assert.equal(input, token);
      saved = target;
    },
    forget(target) {
      if (saved === target) saved = '';
    },
  };
  const save = (target: string) => routes('/api/desktop/sign-in', 'POST', { origin: target, token });
  await assert.rejects(() => save(origin), Problem);
  const untrusted = 'http://127.0.0.1:1234';
  for (const url of [untrusted, origin]) await routes('/api/desktop/servers', 'POST', { origin: url });
  await assert.rejects(() => save(untrusted), Problem);
  assert.equal(saved, '');
  const config = (await save(origin)) as { remembered: string[] };
  assert.deepEqual(config.remembered, [origin]);
  assert(!JSON.stringify(config).includes(token));
  assert(!readFileSync(join(directory, 'workspaces.json'), 'utf8').includes(token));
  await routes('/api/desktop/sign-in', 'DELETE', { origin });
  assert.equal(saved, '');
  await save(origin);
  await routes('/api/desktop/servers', 'DELETE', { origin });
  assert.equal(saved, '');
});

test('Keychain protection fails closed and a copied encrypted record cannot switch origins', async (t) => {
  const { directory } = fixture(t);
  const origin = 'https://example.org';
  const token = secret();
  const other = 'https://example.org:9443';
  let unlocked = false;
  let envelope = '';
  const keys = new Credentials(directory, {
    async isAsyncEncryptionAvailable() {
      return unlocked;
    },
    async encryptStringAsync(text) {
      envelope = text;
      return Buffer.from('ciphertext');
    },
    async decryptStringAsync() {
      return { result: envelope };
    },
  });
  await assert.rejects(() => keys.save(origin, token));
  assert(!keys.has(origin));
  unlocked = true;
  await keys.save(origin, token);
  assert.equal(await keys.read(origin), token);
  assert.equal(readFileSync(join(directory, 'server-' + digest(origin) + '.enc'), 'utf8'), 'ciphertext');
  const first = envelope;
  await keys.save(other, secret());
  envelope = first;
  await assert.rejects(() => keys.read(other));
  keys.forget(origin);
  assert(!keys.has(origin));
  await assert.rejects(() => signIn('http://localhost', token), Problem);
});

test('remembered login only posts to the owner endpoint without following redirects', async (t) => {
  const origin = 'https://example.org';
  const token = secret(),
    value = secret();
  const mock = t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    assert.equal(url, origin + '/api/login');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, JSON.stringify({ token }));
    return new Response(null, {
      headers: { 'set-cookie': '__Host-uts=' + value + '; HttpOnly; Secure; Path=/' },
    });
  });
  assert.equal(await signIn(origin, token), value);
  mock.mock.mockImplementation(async () => new Response(null, { status: 401 }));
  await assert.rejects(() => signIn(origin, token), Problem);
  mock.mock.mockImplementation(async () => new Response(null, { status: 307 }));
  await assert.rejects(() => signIn(origin, token), Problem);
});

test('transfer reads the chosen revision and never follows redirects or sends handoff metadata', async (t) => {
  const { routes, host, store } = fixture(t);
  const { id } = store.create(
    {
      kind: 'docs',
      title: 'Reviewed',
      space: 'Work',
      summary: 'Private',
      sources: ['Hidden'],
      files: { 'brief.md': 'Chosen' },
      entry: 'brief.md',
    },
    'author',
  );
  store.update(id, 1, { files: { 'brief.md': 'Private edit' } }, 'editor');
  let redirected = 0;
  const sink = await listen(
    t,
    createServer((_, res) => {
      redirected++;
      res.end();
    }),
  );
  const requests: unknown[] = [];
  const origin = await listen(
    t,
    createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      requests.push(JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(307, { location: sink });
      res.end();
    }),
  );
  const send = () =>
    routes('/api/desktop/publication', 'POST', { origin, id, action: 'publish', expected: 0, sourceRev: 1 });
  const fails = (code: number) => (e: unknown) => e instanceof Problem && e.status === code;
  await assert.rejects(send, fails(404));
  await routes('/api/desktop/servers', 'POST', { origin });
  await assert.rejects(send, fails(403));
  assert.equal(requests.length, 0);
  host.cookie = async () => 'uts=' + secret();
  await assert.rejects(send, fails(502));
  assert.equal(redirected, 0);
  assert.deepEqual(requests, [
    {
      expected: 0,
      sourceRev: 1,
      title: 'Reviewed',
      entry: 'brief.md',
      kind: 'docs',
      files: { 'brief.md': 'Chosen' },
    },
  ]);
});

test('desktop sends access changes without files or passwords in the local profile', async (t) => {
  const { directory, routes, host, store } = fixture(t);
  const { id } = store.create(
    {
      kind: 'docs',
      title: 'Client review',
      space: 'Work',
      summary: 'Private notes',
      sources: [],
      files: { 'brief.md': 'Review' },
      entry: 'brief.md',
    },
    'owner',
  );
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  const shareId = randomUUID();
  const published = { artifactId: randomUUID(), shareId, rev: 1, sourceRev: 1, accessTag: digest('first') };
  const token = secret();
  const password = secret();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const origin = await listen(
    t,
    createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      sent.push({ method: req.method!, body: JSON.parse(Buffer.concat(chunks).toString()) });
      res.end(
        JSON.stringify(
          req.method === 'PUT'
            ? { ...published, protected: true, expiresAt, token }
            : { ...published, protected: false, expiresAt: null, accessTag: digest('changed') },
        ),
      );
    }),
  );
  await routes('/api/desktop/servers', 'POST', { origin });
  host.cookie = async () => 'uts=' + secret();
  const call = (input: object) => routes('/api/desktop/publication', 'POST', { id, origin, ...input });
  const draft = { action: 'publish', sourceRev: 1, expected: 0 };
  await assert.rejects(() => call({ ...draft, password: 'short' }));
  await assert.rejects(() => call({ ...draft, expiresAt: '2000-01-01T00:00:00Z' }));
  assert.deepEqual(await call({ ...draft, password, expiresAt }), {
    publication: { ...published, protected: true, expiresAt },
    url: origin + '/s#' + token,
  });
  const guard = { expected: 1, expectedShareId: shareId, expectedTag: published.accessTag };
  const policy = { ...guard, password: null, expiresAt: null };
  await assert.rejects(() => call({ ...policy, action: 'protect', files: {} }));
  await call({ ...policy, action: 'protect' });
  assert.equal(sent.length, 2);
  assert.equal(sent[0].body.password, password);
  assert.equal(sent[0].body.expiresAt, expiresAt);
  assert.equal(sent[0].body.summary, undefined);
  assert.deepEqual(sent[1], { method: 'PATCH', body: policy });
  assert.deepEqual(JSON.parse(readFileSync(join(directory, 'workspaces.json'), 'utf8')), {
    started: false,
    servers: [origin],
    publications: [{ origin, id, sourceRev: 1, expiresAt: null }],
  });
  const reload = desktopRoutes(store, directory, host);
  assert.equal(
    ((await reload('/api/desktop', 'GET', null)) as { publications: unknown[] }).publications.length,
    1,
  );
  await reload('/api/desktop/servers', 'DELETE', { origin });
  assert.deepEqual(JSON.parse(readFileSync(join(directory, 'workspaces.json'), 'utf8')).publications, []);
});
