import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { digest } from '../src/access.js';
import { Problem, type Draft } from '../src/model.js';
import { Store } from '../src/store.js';

const draft: Draft = {
  title: 'Pick a day',
  kind: 'poll',
  entry: 'responses.json',
  space: 'Research',
  summary: '',
  sources: [],
  files: {
    'responses.json': JSON.stringify({
      type: 'poll',
      question: 'Which day?',
      options: ['Monday', 'Tuesday'],
      multiple: false,
    }),
  },
};
const token = digest('meeting');
const alice = digest('alice');
const bob = digest('bob');
const open = { expected: 0, open: true, showResults: true };
const empty = { version: 0, open: false, showResults: false, answers: [] };
const vote = { expected: 0, choices: [1] };
const fails = (code: number) => (e: unknown) => e instanceof Problem && e.status === code;

function database(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'space-responses-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'test.sqlite');
}
function setup(t: TestContext, file = ':memory:') {
  const store = new Store(file);
  t.after(() => store.close());
  const { id } = store.create(draft, 'owner');
  const share = store.share(id, 1, token, null, null);
  return { store, id, shareId: share.id, tag: share.accessTag, grant: store.grant(token) };
}

test('opening a workspace adds response tables without changing existing grants or answers', (t) => {
  const file = database(t);
  const initial = new Store(file);
  const { id } = initial.create(draft, 'owner');
  const link = initial.share(id, 1, token, null, null);
  initial.close();
  const db = new DatabaseSync(file);
  db.exec('DROP TRIGGER close_response_round; DROP TABLE responses; DROP TABLE response_rounds;');
  db.close();
  const loaded = new Store(file);
  try {
    assert.deepEqual(loaded.shares(id), [link]);
    assert.deepEqual(loaded.responseState(id, link.id, 1), empty);
    loaded.configureResponses(id, link.id, 1, link.accessTag, open);
    loaded.submitResponse(loaded.grant(token), alice, vote);
  } finally {
    loaded.close();
  }
  const reopened = new Store(file);
  t.after(() => reopened.close());
  assert.deepEqual(reopened.responseState(id, link.id, 1).answers, [
    { participant: alice, version: 1, choices: [1] },
  ]);
});

test('each participant and the owner can update only the version they read', (t) => {
  const file = database(t);
  const { store, id, shareId, tag, grant } = setup(t, file);
  const other = new Store(file);
  t.after(() => other.close());
  assert.deepEqual(other.responseRevisions(id, shareId), []);
  assert.deepEqual(store.responseState(id, shareId, 1), empty);
  assert.throws(() => other.submitResponse(grant, bob, vote), fails(409));
  assert.throws(() => store.configureResponses(id, shareId, 1, tag, { ...open, expected: 1 }), fails(409));
  store.configureResponses(id, shareId, 1, tag, open);
  assert.throws(() => other.configureResponses(id, shareId, 1, tag, open), fails(409));
  store.submitResponse(grant, alice, vote);
  assert.throws(() => other.submitResponse(grant, alice, vote), fails(409));
  assert.throws(() => other.submitResponse(grant, bob, { ...vote, expected: 1 }), fails(409));
  other.submitResponse(grant, bob, vote);
  store.submitResponse(grant, alice, { expected: 1, choices: [0] });
  assert.throws(() => other.submitResponse(grant, alice, { expected: 1, choices: [1] }), fails(409));
  other.configureResponses(id, shareId, 1, tag, { expected: 1, open: false, showResults: false });
  assert.throws(() => store.submitResponse(grant, bob, { ...vote, expected: 1 }), fails(409));
  const state = store.responseState(id, shareId, 1);
  assert.deepEqual({ ...state, answers: [] }, { ...empty, version: 2 });
  assert.equal(state.answers.length, 2);
  assert.deepEqual(
    state.answers.find((a) => a.participant === alice),
    { participant: alice, version: 2, choices: [0] },
  );
  assert.deepEqual(
    state.answers.find((a) => a.participant === bob),
    { participant: bob, version: 1, choices: [1] },
  );
  assert.equal(store.head(id), 1);
});

test('a participant query scopes hidden ballots and the viewer checks only the round settings', (t) => {
  const { store, id, shareId, tag, grant } = setup(t);
  store.configureResponses(id, shareId, 1, tag, { ...open, showResults: false });
  store.submitResponse(grant, alice, vote);
  const read = (participant?: string) => store.responseState(id, shareId, 1, participant);
  assert.deepEqual(read(bob).answers, []);
  store.submitResponse(grant, bob, { expected: 0, choices: [0] });
  assert.equal(read().answers.length, 2);
  assert.deepEqual(read(alice).answers, [{ participant: alice, version: 1, choices: [1] }]);
  assert.deepEqual(read(bob).answers, [{ participant: bob, version: 1, choices: [0] }]);
  store.configureResponses(id, shareId, 1, tag, { ...open, expected: 1 });
  assert.deepEqual(read(bob), read());
  assert.deepEqual(read(''), { version: 2, open: true, showResults: true, answers: [] });
});

test('links are isolated across password changes, expiry and revocation', (t) => {
  const file = database(t);
  const { store, id, shareId, tag, grant } = setup(t, file);
  const duplicate = store.create(draft, 'owner');
  assert.throws(() => store.responseState(duplicate.id, shareId, 1), fails(404));
  assert.throws(() => store.responseRevisions(duplicate.id, shareId), fails(404));
  assert.throws(() => store.configureResponses(duplicate.id, shareId, 1, tag, open), fails(404));
  const second = store.share(id, 1, digest('private'), null, null);
  store.configureResponses(id, shareId, 1, tag, open);
  assert.deepEqual(store.responseState(id, second.id, 1), empty);
  const changed = store.protect(id, shareId, tag, digest('passphrase'), null);
  assert.throws(() => store.submitResponse(grant, alice, vote), fails(409));
  assert.throws(() => store.configureResponses(id, shareId, 1, tag, { ...open, expected: 1 }), fails(409));
  const protectedGrant = store.grant(token);
  const expiresAt = new Date(Date.now() + 60000).toISOString();
  store.protect(id, shareId, changed.accessTag, undefined, expiresAt);
  assert.throws(() => store.submitResponse(protectedGrant, alice, vote), fails(409));
  const current = store.grant(token);
  store.submitResponse(current, alice, vote);
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  const expired = '2000-01-01T00:00:00Z';
  db.prepare('UPDATE shares SET expiresAt=? WHERE id=?').run(expired, shareId);
  const expiredTag = store.shares(id).find((s) => s.id === shareId)!.accessTag;
  assert.throws(() => store.submitResponse({ ...current, expiresAt: expired }, bob, vote), fails(404));
  assert.throws(
    () => store.configureResponses(id, shareId, 1, expiredTag, { ...open, expected: 1 }),
    fails(404),
  );
  assert.equal(store.responseState(id, shareId, 1).answers.length, 1);
  store.revoke(id, shareId, expiredTag);
  assert.throws(() => store.submitResponse(current, bob, vote), fails(404));
  assert.throws(() => store.responseState(id, shareId, 1), fails(404));
  assert.equal(db.prepare('SELECT 1 FROM responses').get(), undefined);
  assert.equal(db.prepare('SELECT 1 FROM response_rounds').get(), undefined);
  assert.deepEqual(store.responseState(id, second.id, 1), empty);
});

test('moving a link closes the source round and never exposes it when returning', (t) => {
  const { store, id, shareId, tag, grant } = setup(t);
  store.configureResponses(id, shareId, 1, tag, open);
  store.submitResponse(grant, alice, vote);
  store.update(id, 1, { title: 'Other day' }, 'owner');
  assert.throws(() => store.configureResponses(id, shareId, 2, tag, open), fails(409));
  const next = store.repin(id, shareId, 2, tag);
  assert.deepEqual(store.responseState(id, shareId, 2), empty);
  assert.deepEqual(store.responseState(id, shareId, 1), {
    ...empty,
    version: 2,
    answers: [{ participant: alice, version: 1, choices: [1] }],
  });
  store.configureResponses(id, shareId, 2, next.accessTag, open);
  assert.throws(() => store.submitResponse(grant, bob, vote), fails(409));
  store.submitResponse(store.grant(token), alice, vote);
  assert.deepEqual(store.responseRevisions(id, shareId), [2, 1]);
  store.repin(id, shareId, 1, next.accessTag);
  assert.throws(() => store.configureResponses(id, shareId, 1, tag, { ...open, expected: 1 }), fails(409));
  assert.throws(() => store.submitResponse(grant, bob, vote), fails(409));
  assert.equal(store.responseState(id, shareId, 1).showResults, false);
  store.configureResponses(id, shareId, 1, tag, { ...open, expected: 2 });
  store.submitResponse(store.grant(token), bob, vote);
  assert.equal(store.responseState(id, shareId, 1).answers.length, 2);
  assert.equal(store.responseState(id, shareId, 2).answers.length, 1);
});

test('the history list bounds configured rounds without discarding their data', (t) => {
  const { store, id, shareId, tag, grant } = setup(t);
  store.configureResponses(id, shareId, 1, tag, open);
  store.submitResponse(grant, alice, vote);
  let access = tag;
  for (let rev = 2; rev <= 52; rev++) {
    store.update(id, rev - 1, { title: 'Day ' + rev }, 'owner');
    access = store.repin(id, shareId, rev, access).accessTag;
    if (rev !== 40) store.configureResponses(id, shareId, rev, access, open);
  }
  const revisions = store.responseRevisions(id, shareId);
  assert.equal(revisions.length, 50);
  assert.equal(revisions[0], 52);
  assert.equal(revisions.at(-1), 2);
  assert.ok(!revisions.includes(40));
  assert.equal(store.responseState(id, shareId, 1).answers.length, 1);
});

test('publishing a desktop snapshot closes its hosted round, and removing it cascades', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const key = digest('publication');
  const { artifactId, shareId, accessTag } = store.publish(key, {
    ...draft,
    sourceRev: 1,
    expected: 0,
    tokenHash: token,
    passwordHash: null,
    expiresAt: null,
  });
  store.configureResponses(artifactId, shareId, 1, accessTag, open);
  store.submitResponse(store.grant(token), alice, vote);
  const update = store.publish(key, {
    ...draft,
    sourceRev: 2,
    expected: 1,
    expectedShareId: shareId,
    expectedTag: accessTag,
  });
  assert.deepEqual(store.responseState(artifactId, shareId, 2), empty);
  assert.equal(store.responseState(artifactId, shareId, 1).open, false);
  store.unpublish(key, { expected: 2, expectedShareId: shareId, expectedTag: update.accessTag });
  assert.throws(() => store.responseState(artifactId, shareId, 1), fails(404));
});

test('a full round keeps existing answers editable without admitting new participants', (t) => {
  const { store, id, shareId, tag, grant } = setup(t);
  store.configureResponses(id, shareId, 1, tag, open);
  for (let i = 0; i < 500; i++) store.submitResponse(grant, digest(String(i)), vote);
  assert.throws(() => store.submitResponse(grant, bob, vote), fails(429));
  assert.throws(() => store.submitResponse(grant, digest('1'), vote), fails(409));
  store.submitResponse(grant, digest('1'), { expected: 1, choices: [0] });
  assert.equal(store.responseState(id, shareId, 1).answers.length, 500);
});
