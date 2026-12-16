import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { ZodError } from 'zod';
import { digest } from '../src/access.js';
import { Problem, type Publication } from '../src/model.js';
import { routePublication } from '../src/publication.js';
import { Store } from '../src/store.js';

const key = digest('synthetic target');
const draft = {
  expected: 0,
  sourceRev: 5,
  kind: 'docs',
  title: 'Reviewed findings',
  entry: 'report.md',
  files: { 'report.md': 'Report', 'data/input.csv': 'Date,Visits' },
};
const target = ({ rev, shareId, accessTag }: Publication) => ({
  expected: rev,
  expectedShareId: shareId,
  expectedTag: accessTag,
});
const statusCode = (code: number) => (error: unknown) => error instanceof Problem && error.status === code;

function setup(t: TestContext, file = ':memory:') {
  const store = new Store(file);
  t.after(() => store.close());
  function request(method: string, input?: unknown) {
    return routePublication(store, key, method, input);
  }
  async function create() {
    const { token, ...published } = (await request('PUT', draft)) as Publication & { token: string };
    return { token, published };
  }
  return { store, request, create };
}

test('the hosted copy and its reader link commit together and updates replace the exact file set', async (t) => {
  const { store, request, create } = setup(t);
  assert.equal(await request('GET'), null);
  const { token, published } = await create();
  assert.equal(published.rev, 1);
  assert.equal(published.sourceRev, 5);
  assert.deepEqual(await request('GET'), published);
  const copy = store.get(published.artifactId);
  assert.equal(copy.space, 'Published');
  assert.equal(copy.author, 'owner');
  assert.deepEqual(copy.sources, []);
  assert.equal(copy.summary, '');
  assert.deepEqual(copy.files, draft.files);
  assert.equal(store.grant(digest(token)).id, published.shareId);
  assert.throws(() => store.grant(token), statusCode(404));
  await assert.rejects(create, statusCode(409));
  const files = { 'report.md': 'Revised' };
  const update = { ...draft, ...target(published), files, sourceRev: 8 };
  const next = (await request('PUT', update)) as Publication;
  assert.notEqual(next.accessTag, published.accessTag);
  assert.deepEqual(next, { ...published, sourceRev: 8, rev: 2, accessTag: next.accessTag });
  assert.deepEqual(await request('GET'), next);
  assert.equal(store.grant(digest(token)).rev, 2);
  assert.deepEqual(store.get(copy.id).files, files);
  assert.deepEqual(store.get(copy.id, 1), copy);
  await assert.rejects(() => request('PUT', update), statusCode(409));
  await assert.rejects(() => request('DELETE', target(published)), statusCode(409));
  assert.deepEqual(await request('DELETE', target(next)), { ok: true });
  assert.throws(() => store.grant(digest(token)), statusCode(404));
  assert.equal(await request('GET'), null);
  assert.equal(store.history(copy.id).length, 2);
});

test('remote drafts and manual repins block desktop writes but allow reviewed revocation', async (t) => {
  const { store, request, create } = setup(t);
  const { published } = await create();
  const { artifactId, shareId } = published;
  const other = store.share(artifactId, 1, digest('other'), null, null);
  const manual = store.update(artifactId, 1, { title: 'Server edit' }, 'owner');
  await assert.rejects(() => request('PUT', { ...draft, ...target(published) }), statusCode(409));
  const { accessTag } = store.repin(artifactId, shareId, 2, published.accessTag);
  const current = { ...published, rev: 2, accessTag };
  assert.deepEqual(await request('GET'), current);
  await assert.rejects(() => request('PUT', { ...draft, ...target(current) }), statusCode(409));
  await assert.rejects(() => request('DELETE', target(published)), statusCode(409));
  assert.deepEqual(await request('DELETE', target(current)), { ok: true });
  assert.deepEqual(store.get(artifactId), manual);
  assert.deepEqual(store.shares(artifactId), [other]);
});

test('a revoked publication cannot be updated or used to revoke a fresh link at the same revision', async (t) => {
  const { store, request, create } = setup(t);
  const { published } = await create();
  store.revoke(published.artifactId, published.shareId, published.accessTag);
  assert.equal(await request('GET'), null);
  const update = { ...draft, ...target(published) };
  await assert.rejects(() => request('PUT', update), statusCode(409));
  const next = await create();
  assert.notEqual(next.published.shareId, published.shareId);
  await assert.rejects(() => request('PUT', update), statusCode(409));
  await assert.rejects(() => request('DELETE', target(published)), statusCode(409));
  await assert.rejects(
    () => routePublication(store, digest('wrong key'), 'DELETE', target(next.published)),
    statusCode(409),
  );
  assert.deepEqual(await request('GET'), next.published);
});

test('the publication boundary rejects unreviewed fields, bad paths and incomplete expectations', async (t) => {
  const { store, request } = setup(t);
  await assert.rejects(() => routePublication(store, 'bad', 'GET', null), statusCode(400));
  await assert.rejects(() => request('POST', draft), statusCode(405));
  for (const properties of [
    { sources: ['Private notes'] },
    { space: 'Tests' },
    { summary: 'Draft' },
    { author: 'owner' },
    { files: { '../x': 'outside' } },
    { expected: 1 },
    { expectedShareId: randomUUID() },
    { sourceRev: 0 },
  ])
    await assert.rejects(() => request('PUT', { ...draft, ...properties }), ZodError);
  await assert.rejects(() => request('DELETE', { expected: 0, expectedShareId: randomUUID() }), ZodError);
  await assert.rejects(() => request('PUT', { ...draft, entry: 'missing.md' }), statusCode(400));
  assert.deepEqual(store.list(), []);
});

test('a failed publication rolls back the artifact, grant, index and publication mapping', async (t) => {
  const file = join(tmpdir(), randomUUID() + '.sqlite');
  const { store, request, create } = setup(t, file);
  const check = new DatabaseSync(file);
  t.after(() => {
    check.close();
    unlinkSync(file);
  });
  check.exec(
    "CREATE TRIGGER reject_create BEFORE INSERT ON publications BEGIN SELECT RAISE(ABORT,'failure'); END;",
  );
  await assert.rejects(create, /failure/);
  assert.equal(await request('GET'), null);
  assert.deepEqual(store.list(), []);
  assert.equal(check.prepare('SELECT COUNT(*) AS n FROM shares').get()?.n, 0);
  check.exec('DROP TRIGGER reject_create');
  const { published, token } = await create();
  const other = new Store(file);
  t.after(() => other.close());
  assert.deepEqual(other.publication(key), published);
  check.exec("CREATE TRIGGER reject_repin BEFORE UPDATE ON shares BEGIN SELECT RAISE(ABORT,'failure'); END;");
  await assert.rejects(
    () => request('PUT', { ...draft, ...target(published), title: 'Unfinished', sourceRev: 7 }),
    /failure/,
  );
  assert.equal(other.grant(digest(token)).rev, 1);
  assert.deepEqual(other.publication(key), published);
  assert.equal(other.history(published.artifactId).length, 1);
  assert.equal(other.list({ q: 'Reviewed' }).length, 1);
  assert.deepEqual(other.list({ q: 'Unfinished' }), []);
});

test('publication access changes keep the exact snapshot and prevent stale updates on either surface', async (t) => {
  const { request, store } = setup(t);
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
  await assert.rejects(() => request('PUT', { ...draft, password: 'short' }), ZodError);
  await assert.rejects(
    () => request('PUT', { ...draft, expiresAt: '2000-01-01T00:00:00Z' }),
    statusCode(400),
  );
  assert.deepEqual(store.list(), []);
  const password = randomUUID();
  const { token, ...published } = (await request('PUT', { ...draft, password, expiresAt })) as Publication & {
    token: string;
  };
  const hash = store.grant(digest(token)).passwordHash;
  assert.ok(hash && !hash.includes(password));
  assert.ok(published.protected);
  assert.equal(published.expiresAt, expiresAt);
  assert.deepEqual(await request('GET'), published);
  const update = { ...draft, ...target(published), sourceRev: 6 };
  await assert.rejects(() => request('PUT', { ...update, password }), ZodError);
  const next = (await request('PUT', update)) as Publication;
  assert.equal(store.grant(digest(token)).passwordHash, hash);
  assert.equal(next.expiresAt, expiresAt);
  const changed = (await request('PATCH', { ...target(next), expiresAt: null })) as Publication;
  assert.equal(changed.rev, next.rev);
  assert.equal(changed.sourceRev, next.sourceRev);
  assert.equal(store.grant(digest(token)).passwordHash, hash);
  assert.equal(changed.expiresAt, null);
  assert.notEqual(changed.accessTag, next.accessTag);
  await assert.rejects(() => request('DELETE', target(next)), statusCode(409));
  await assert.rejects(() => request('PUT', { ...draft, ...target(next) }), statusCode(409));
  await assert.rejects(
    () => request('PATCH', { ...target(next), password: null, expiresAt: null }),
    statusCode(409),
  );
  await assert.rejects(
    () => request('PATCH', { ...target(changed), files: draft.files, expiresAt: null }),
    ZodError,
  );
  await assert.rejects(
    () => request('PATCH', { ...target(changed), expectedShareId: randomUUID(), expiresAt: null }),
    statusCode(409),
  );
  store.protect(next.artifactId, next.shareId, changed.accessTag, null, expiresAt);
  const fresh = (await request('GET')) as Publication;
  assert.equal(fresh.protected, false);
  assert.equal(fresh.shareId, published.shareId);
  assert.equal(store.grant(digest(token)).id, fresh.shareId);
  assert.equal(store.history(fresh.artifactId).length, 2);
  await assert.rejects(() => request('PUT', { ...draft, ...target(changed) }), statusCode(409));
  assert.deepEqual(await request('DELETE', target(fresh)), { ok: true });
});

test('public cards follow reviewed revisions, expire independently and never appear on protected links', async (t) => {
  const { store, request } = setup(t);
  const image = readFileSync(new URL('../docs/assets/social.jpg', import.meta.url)).toString('base64');
  const preview = { title: 'Public title', description: 'For readers', image };
  for (const invalid of [
    { image: 'https://example.org/cover' },
    { image: 'x'.repeat(524289) },
    { title: ' ' },
    { description: 'x'.repeat(301) },
  ])
    await assert.rejects(request('PUT', { ...draft, preview: { ...preview, ...invalid } }), ZodError);
  const created = (await request('PUT', { ...draft, preview })) as Publication;
  const id = created.shareId;
  assert.deepEqual({ ...store.preview(id, true) }, preview);
  assert.equal(store.preview(id, false)?.image, '');
  const next = (await request('PUT', {
    ...draft,
    ...target(created),
    sourceRev: 6,
    preview: { ...preview, title: 'Second' },
  })) as Publication;
  await assert.rejects(request('PUT', { ...draft, ...target(created), preview }), statusCode(409));
  assert.equal(store.preview(id, false)?.title, 'Second');
  const guarded = (await request('PATCH', {
    ...target(next),
    password: 'Protect grant',
    expiresAt: null,
  })) as Publication;
  assert.equal(store.preview(id, true), null);
  await request('PATCH', { ...target(guarded), password: null, expiresAt: null });
  assert.equal(store.preview(id, true), null);
  const item = store.get(created.artifactId);
  const link = store.share(
    item.id,
    1,
    digest('test reader'),
    null,
    new Date(Date.now() + 60000).toISOString(),
    preview,
  );
  assert.equal(store.preview(link.id, false)?.title, preview.title);
  const updated = store.repin(item.id, link.id, 2, link.accessTag);
  assert.equal(store.preview(link.id, true), null);
  store.repin(item.id, link.id, 1, updated.accessTag, preview);
  assert.equal(store.preview(link.id, true)?.image, image);
  const later = Date.now() + 120000;
  t.mock.method(Date, 'now', () => later);
  assert.equal(store.preview(link.id, true), null);
});
