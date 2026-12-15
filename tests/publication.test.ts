import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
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
const target = ({ rev, shareId }: Publication) => ({ expected: rev, expectedShareId: shareId });
const statusCode = (code: number) => (error: unknown) => error instanceof Problem && error.status === code;

function setup(t: TestContext, file = ':memory:') {
  const store = new Store(file);
  t.after(() => store.close());
  function request(method: string, input?: unknown) {
    return routePublication(store, key, method, input);
  }
  function create() {
    const { token, ...published } = request('PUT', draft) as Publication & { token: string };
    return { token, published };
  }
  return { store, request, create };
}

test('the hosted copy and its reader link commit together and updates replace the exact file set', (t) => {
  const { store, request, create } = setup(t);
  assert.equal(request('GET'), null);
  const { token, published } = create();
  assert.equal(published.rev, 1);
  assert.equal(published.sourceRev, 5);
  assert.deepEqual(request('GET'), published);
  const copy = store.get(published.artifactId);
  assert.equal(copy.space, 'Published');
  assert.equal(copy.author, 'owner');
  assert.deepEqual(copy.sources, []);
  assert.equal(copy.summary, '');
  assert.deepEqual(copy.files, draft.files);
  assert.equal(store.grant(digest(token)).id, published.shareId);
  assert.throws(() => store.grant(token), statusCode(404));
  assert.throws(create, statusCode(409));
  const files = { 'report.md': 'Revised' };
  const update = { ...draft, ...target(published), files, sourceRev: 8 };
  const next = { ...published, sourceRev: 8, rev: 2 };
  assert.deepEqual(request('PUT', update), next);
  assert.deepEqual(request('GET'), next);
  assert.equal(store.grant(digest(token)).rev, 2);
  assert.deepEqual(store.get(copy.id).files, files);
  assert.deepEqual(store.get(copy.id, 1), copy);
  assert.throws(() => request('PUT', update), statusCode(409));
  assert.throws(() => request('DELETE', target(published)), statusCode(409));
  assert.deepEqual(request('DELETE', target(next)), { ok: true });
  assert.throws(() => store.grant(digest(token)), statusCode(404));
  assert.equal(request('GET'), null);
  assert.equal(store.history(copy.id).length, 2);
});

test('remote drafts and manual repins block desktop writes but allow reviewed revocation', (t) => {
  const { store, request, create } = setup(t);
  const { published } = create();
  const { artifactId, shareId } = published;
  const other = store.share(artifactId, 1, digest('other'), null, null);
  const manual = store.update(artifactId, 1, { title: 'Server edit' }, 'owner');
  assert.throws(() => request('PUT', { ...draft, ...target(published) }), statusCode(409));
  store.repin(artifactId, shareId, 2);
  const current = { ...published, rev: 2 };
  assert.deepEqual(request('GET'), current);
  assert.throws(() => request('PUT', { ...draft, ...target(current) }), statusCode(409));
  assert.throws(() => request('DELETE', target(published)), statusCode(409));
  assert.deepEqual(request('DELETE', target(current)), { ok: true });
  assert.deepEqual(store.get(artifactId), manual);
  assert.deepEqual(store.shares(artifactId), [other]);
});

test('a revoked publication cannot be updated or used to revoke a fresh link at the same revision', (t) => {
  const { store, request, create } = setup(t);
  const { published } = create();
  store.revoke(published.artifactId, published.shareId);
  assert.equal(request('GET'), null);
  const update = { ...draft, ...target(published) };
  assert.throws(() => request('PUT', update), statusCode(409));
  const next = create();
  assert.notEqual(next.published.shareId, published.shareId);
  assert.throws(() => request('PUT', update), statusCode(409));
  assert.throws(() => request('DELETE', target(published)), statusCode(409));
  assert.throws(
    () => routePublication(store, digest('wrong key'), 'DELETE', target(next.published)),
    statusCode(409),
  );
  assert.deepEqual(request('GET'), next.published);
});

test('the publication boundary rejects unreviewed fields, bad paths and incomplete expectations', (t) => {
  const { store, request } = setup(t);
  assert.throws(() => routePublication(store, 'bad', 'GET', null), statusCode(400));
  assert.throws(() => request('PATCH', draft), statusCode(405));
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
    assert.throws(() => request('PUT', { ...draft, ...properties }), ZodError);
  assert.throws(() => request('DELETE', { expected: 0, expectedShareId: randomUUID() }), ZodError);
  assert.throws(() => request('PUT', { ...draft, entry: 'missing.md' }), statusCode(400));
  assert.deepEqual(store.list(), []);
});

test('a failed publication rolls back the artifact, grant, index and publication mapping', (t) => {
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
  assert.throws(create, /failure/);
  assert.equal(request('GET'), null);
  assert.deepEqual(store.list(), []);
  assert.equal(check.prepare('SELECT COUNT(*) AS n FROM shares').get()?.n, 0);
  check.exec('DROP TRIGGER reject_create');
  const { published, token } = create();
  const other = new Store(file);
  t.after(() => other.close());
  assert.deepEqual(other.publication(key), published);
  check.exec("CREATE TRIGGER reject_repin BEFORE UPDATE ON shares BEGIN SELECT RAISE(ABORT,'failure'); END;");
  assert.throws(
    () => request('PUT', { ...draft, ...target(published), title: 'Unfinished', sourceRev: 7 }),
    /failure/,
  );
  assert.equal(other.grant(digest(token)).rev, 1);
  assert.deepEqual(other.publication(key), published);
  assert.equal(other.history(published.artifactId).length, 1);
  assert.equal(other.list({ q: 'Reviewed' }).length, 1);
  assert.deepEqual(other.list({ q: 'Unfinished' }), []);
});
