import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { Miniflare } from 'miniflare';

const dir = '.cloudflare/output/v1/workers/default/';
const config = JSON.parse(readFileSync(dir + 'worker.config.json', 'utf8'));
const origin = 'https://space.example.test';
const key = () => randomBytes(36).toString('hex');

for (const useBucket of config.env.FILES ? [true, false] : [false]) {
  test('built Worker serves a workspace with ' + (useBucket ? 'D1 and R2' : 'D1 only'), (t) =>
    exercise(t, useBucket),
  );
}

async function exercise(t, useBucket) {
  const bindings = { ...config.env };
  if (!useBucket) delete bindings.FILES;
  const owner = key(),
    agent = key();
  const mainModule = config.manifest.mainModule;
  const mf = new Miniflare({
    workers: [
      {
        config: {
          ...config,
          manifest: {
            mainModule,
            modules: { [mainModule]: { type: 'esm', contents: readFileSync(dir + 'bundle/' + mainModule) } },
          },
          env: {
            ...bindings,
            UTS_ORIGIN: { type: 'text', value: origin },
            UTS_OWNER_TOKEN: { type: 'text', value: owner },
            UTS_AGENT_DEFAULT: { type: 'text', value: agent },
          },
          assets: { ...config.assets, hasUserWorker: true, directory: dir + 'assets' },
        },
      },
    ],
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB');
  let cookie = '';
  const call = (path, method = 'GET', input, session = cookie, headers = {}) =>
    mf.dispatchFetch(origin + path, {
      method,
      headers: { origin, cookie: session, 'content-type': 'application/json', ...headers },
      body: input === undefined ? undefined : JSON.stringify(input),
    });
  const json = async (...args) => {
    const response = await call(...args);
    if (!response.ok)
      assert.fail(args[0] + ' ' + response.status + ' ' + (await response.text()).slice(0, 300));
    return response.json();
  };
  assert.deepEqual(await json('/healthz'), { ok: true });
  assert.ok(await db.prepare("SELECT name FROM sqlite_master WHERE name='app_data'").first());
  const home = await call('/');
  const html = await home.text();
  assert.match(html, /Use That Space/);
  const script = html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1];
  assert.ok(script);
  const workerFile = readdirSync(dir + 'assets/assets').find((f) => /^react-worker-.*\.js$/.test(f));
  assert.ok(workerFile, 'Missing React compiler');
  for (const asset of [script, '/assets/' + workerFile]) {
    const res = await call(asset);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Type'), /javascript/);
    assert.ok((await res.text()).length > 1000);
  }
  const frame = await call('/frame');
  assert.match(frame.headers.get('Content-Security-Policy'), /sandbox allow-scripts/);
  assert.match(await frame.text(), /canUseServices/);
  assert.equal((await call('/api/artifacts')).status, 401);
  const login = await call('/api/login', 'POST', { token: owner });
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];
  const draft = {
    space: 'Labs',
    kind: 'html',
    title: 'Çalışma',
    entry: 'index.html',
    files: { 'index.html': '<p>hello</p>' },
    summary: 'private',
    sources: [],
  };
  const a = await json('/api/artifacts', 'POST', draft);
  const route = '/api/artifacts/' + a.id;
  assert.deepEqual(await json(route), a);
  assert.equal((await json('/api/artifacts?q=calisma'))[0].id, a.id);
  assert.equal((await call(route, 'GET', undefined, '', { authorization: 'Bearer ' + agent })).status, 401);
  assert.equal(
    (await call(route, 'GET', undefined, cookie, { origin: 'https://other.example' })).status,
    403,
  );
  const state = route + '/state';
  assert.deepEqual(await json(state + '?rev=1'), { version: 0, value: null });
  const data = { rev: 1, expected: 0, value: { private: 'only on this app' } };
  assert.deepEqual(await json(state, 'PUT', data), { version: 1, value: data.value });
  assert.equal((await call(state, 'PUT', data)).status, 409);

  const edits = await Promise.all(
    ['Alpha', 'Beta'].map((title) => call(route, 'PATCH', { baseRev: 1, title })),
  );
  assert.deepEqual(edits.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await json(route + '/head')).rev, 2);
  assert.equal((await call(state, 'PUT', { ...data, expected: 1 })).status, 409);
  assert.deepEqual((await json(state + '?rev=2')).value, data.value);
  const checkpoint = route + '/checkpoints/2';
  await json(checkpoint, 'PUT', { label: 'ready', expected: '' });
  assert.equal((await call(checkpoint, 'PUT', { label: 'other', expected: '' })).status, 409);
  assert.equal((await json(route + '/history'))[0].label, 'ready');
  await json(route + '/restore', 'POST', { baseRev: 2, rev: 1 });
  const comment = await json(route + '/comments', 'POST', { text: 'Please verify', agent: 'default' });
  assert.equal((await json(route + '/comments'))[0].text, comment.text);
  const tool = async (name, args = {}) => {
    const result = await json(
      '/mcp',
      'POST',
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      '',
      { authorization: 'Bearer ' + agent, accept: 'application/json, text/event-stream' },
    );
    assert.ok(
      result.result && !result.result.isError,
      JSON.stringify(result.error ?? result.result?.content).slice(0, 250),
    );
    return JSON.parse(result.result.content[0].text);
  };
  assert.equal((await tool('artifact_inbox'))[0].id, comment.id);
  await json(route + '/comments/' + comment.id, 'PATCH', { resolved: true });
  assert.equal((await tool('artifact_inbox')).length, 0);
  const sheet = await tool('artifact_create', {
    kind: 'sheets',
    title: 'Metrics',
    entry: 'data.csv',
    files: { 'data.csv': 'one,two' },
  });
  const cell = { id: sheet.id, cell: 'A1', baseRev: 1, values: [['changed']] };
  await tool('sheet_edit', cell);
  assert.deepEqual((await tool('sheet_read', { id: sheet.id, range: 'A1' })).values, [['changed']]);
  const shared = await json(route + '/shares', 'POST', { rev: 1, password: 'private answer' });
  const badge = async () => (await json('/api/artifacts')).find((item) => item.id === a.id).publishedRev;
  assert.equal(await badge(), 1);
  const view = (token, password) => call('/api/view', 'POST', { token, password }, '');
  assert.equal((await view(shared.token)).status, 401);
  const visible = await (await view(shared.token, 'private answer')).json();
  assert.equal(visible.rev, 1);
  assert.equal(visible.summary, '');
  assert.equal(visible.value, undefined);
  const patch = await json(route + '/shares/' + shared.id, 'PATCH', {
    expectedTag: shared.accessTag,
    password: null,
    expiresAt: null,
  });
  assert.equal((await view(shared.token)).status, 200);
  assert.equal(
    (await call(route + '/shares/' + shared.id, 'DELETE', { expectedTag: shared.accessTag })).status,
    409,
  );
  await json(route + '/shares/' + shared.id, 'DELETE', { expectedTag: patch.accessTag });
  assert.equal(await badge(), undefined);
  assert.equal((await view(shared.token)).status, 404);
  const publication = '/api/publications/' + 'b'.repeat(64);
  const snap = { sourceRev: 1, title: draft.title, files: draft.files, kind: draft.kind, entry: draft.entry };
  const image = readFileSync('../docs/assets/social.jpg').toString('base64');
  const preview = { title: 'Public card', description: 'Read together', image };
  const published = await json(publication, 'PUT', { ...snap, preview, expected: 0 });
  const path = '/s/' + published.shareId;
  const card = await (await call(path, 'GET', undefined, '')).text();
  assert.match(card, /property="og:title" content="Public card"/);
  assert.ok(!card.includes(published.token));
  const cover = await call(path + '/cover.jpg', 'GET', undefined, '');
  assert.equal(Buffer.from(await cover.arrayBuffer()).toString('base64'), image);
  assert.equal((await call('/social.jpg')).status, 200);
  const target = (p) => ({ expectedShareId: p.shareId, expected: p.rev, expectedTag: p.accessTag });
  const changed = await json(publication, 'PUT', {
    ...snap,
    ...target(published),
    sourceRev: 3,
    title: 'Shared',
  });
  assert.equal((await (await view(published.token)).json()).title, 'Shared');
  assert.equal((await call(path + '/cover.jpg')).status, 404);
  assert.equal((await call(publication, 'DELETE', target(published))).status, 409);
  await json(publication, 'DELETE', target(changed));
  assert.equal((await view(published.token)).status, 404);
  const poll = await tool('artifact_create', {
    kind: 'poll',
    title: 'Choose',
    entry: 'responses.json',
    files: {
      'responses.json': JSON.stringify({
        type: 'poll',
        options: ['Yes', 'No'],
        question: 'Continue?',
        multiple: false,
      }),
    },
  });
  const polls = '/api/artifacts/' + poll.id;
  const link = await json(polls + '/shares', 'POST', { rev: 1 });
  const admin = polls + '/responses/' + link.id;
  const setup = {
    expectedTag: link.accessTag,
    rev: 1,
    settings: { open: true, expected: 0, showResults: true },
  };
  assert.equal((await json(admin, 'POST', setup)).results.total, 0);
  assert.equal((await call(admin, 'POST', setup)).status, 409);
  const { responseProof: proof } = await (await view(link.token)).json();
  const identity = { token: link.token, proof, participant: key().slice(0, 64) };
  const respond = (input) =>
    call('/api/responses', 'PUT', { ...identity, vote: { choices: [0], expected: 0 }, ...input }, '');
  const writes = await Promise.all([respond({}), respond({})]);
  assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
  const second = await (await respond({ participant: key().slice(0, 64) })).json();
  assert.deepEqual(second.results.counts, [2, 0]);
  const edit = await (await respond({ vote: { choices: [1], expected: 1 } })).json();
  assert.deepEqual(edit.results.counts, [1, 1]);
  await json(polls, 'PATCH', { baseRev: 1, title: 'Another round' });
  const repin = await json(polls + '/shares/' + link.id, 'PATCH', {
    rev: 2,
    expectedTag: link.accessTag,
    preview,
  });
  assert.equal((await call('/s/' + link.id + '/cover.jpg')).status, 200);
  assert.equal((await respond({})).status, 403);
  const closed = await json(admin, 'POST', { rev: 1, expectedTag: repin.accessTag });
  assert.equal(closed.results.open, false);
  assert.equal(closed.results.total, 2);
  await json(polls + '/shares/' + link.id, 'DELETE', { expectedTag: repin.accessTag });
  assert.equal((await call('/s/' + link.id + '/cover.jpg')).status, 404);
  assert.equal(await db.prepare('SELECT * FROM responses WHERE shareId=?').bind(link.id).first(), null);
  const big = 'x'.repeat(2100000);
  const large = await json('/api/artifacts', 'POST', { ...draft, files: { 'index.html': big } });
  assert.equal((await json('/api/artifacts/' + large.id)).files['index.html'].length, big.length);
  const exportZip = await call(route + '/export');
  assert.equal(exportZip.status, 200);
  const imported = await mf.dispatchFetch(origin + '/api/import', {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/zip' },
    body: await exportZip.arrayBuffer(),
  });
  assert.equal(imported.status, 201);
  const { objectKey } = await db
    .prepare('SELECT objectKey FROM revisions WHERE artifactId=? AND rev=1')
    .bind(a.id)
    .first();
  if (useBucket) {
    assert.match(objectKey, /^bundles\//);
    const bucket = await mf.getR2Bucket('FILES');
    await bucket.put(objectKey, 'corrupt test');
  } else {
    assert.match(objectKey, /^d1\//);
    await db
      .prepare("UPDATE bundle_chunks SET body='broken' WHERE objectKey=? AND part=0")
      .bind(objectKey)
      .run();
  }
  const before = (await json('/api/artifacts')).length;
  assert.equal((await call('/api/artifacts', 'POST', draft)).status, 503);
  assert.equal((await json('/api/artifacts')).length, before);
  await json('/api/logout', 'POST', {});
  assert.equal((await call(route)).status, 401);
}
