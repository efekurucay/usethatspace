import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { Problem, type Draft, type Note } from '../src/model.js';
import { Store } from '../src/store.js';

const draft: Draft = {
  title: 'Araştırma Notları',
  space: 'Projects',
  kind: 'docs',
  summary: 'Findings for İstanbul',
  sources: ['https://example.org/study'],
  entry: 'report.md',
  files: { 'report.md': 'Confidential\r\nBody\u0000after', 'assets/table.csv': 'event,count\nvisit,12' },
};

const note: Note = { text: 'Explain this row.', anchor: 'A2', agent: 'Analyst', parentId: null };

function problem(code: number) {
  return (e: unknown) => e instanceof Problem && e.status === code;
}

function memory(t: TestContext) {
  const store = new Store(':memory:');
  t.after(() => store.close());
  return store;
}

function database(t: TestContext) {
  const file = new URL(`./${randomUUID()}.sqlite`, import.meta.url);
  t.after(() => unlinkSync(file));
  return fileURLToPath(file);
}

test('search only the current metadata, with literal prefix terms and exact filters', (t) => {
  const db = memory(t);
  const one = db.create(draft, 'Agent');
  const two = db.create({ ...draft, space: 'Clients', title: 'Unrelated' }, 'Owner');
  assert.deepEqual(
    db.list({}).map((x) => x.id),
    [two.id, one.id],
  );
  assert.deepEqual(
    db.list({ limit: 1, offset: 1 }).map((x) => x.id),
    [one.id],
  );
  assert.deepEqual(
    db.list({ q: 'ARAŞTIRMA İstanbul' }).map((x) => x.id),
    [one.id],
  );
  assert.deepEqual(
    db.list({ q: 'NOTLARI "tab', space: 'Projects', kind: 'docs' }).map((x) => x.id),
    [one.id],
  );
  assert.equal(db.list({ q: 'study' }).length, 2);
  assert.equal(db.list({ q: 'Confidential' }).length, 0);
  assert.equal(db.list({ q: 'Research OR Clients' }).length, 0);
  assert.equal(db.list({ q: '(*) "-:' }).length, 0);
  assert.equal(db.list({ q: 'İSTANBUL', kind: 'slides' }).length, 0);
  assert.equal('files' in db.list({})[0], false);
  assert.throws(() => db.list({ limit: 201 }), problem(400));
  assert.throws(() => db.list({ offset: -1 }), problem(400));

  db.update(one.id, 1, { title: 'Updated', favorite: true }, 'Owner');
  assert.equal(db.list({ q: 'araştırma' }).length, 0);
  assert.deepEqual(
    db.list({ q: 'upd', favorite: true }).map((x) => x.id),
    [one.id],
  );
  db.update(one.id, 2, { archived: true }, 'Owner');
  assert.equal(db.list({ q: 'updated' }).length, 0);
  assert.deepEqual(
    db.list({ archived: true }).map((x) => x.id),
    [one.id],
  );
  assert.deepEqual(db.history(one.id, 2)[0].changed, []);
});

test('a stale agent cannot overwrite an owner edit or restore over a newer revision', (t) => {
  const file = database(t);
  const owner = new Store(file);
  const agent = new Store(file);
  t.after(() => {
    owner.close();
    agent.close();
  });
  const first = owner.create(draft, 'Agent');
  const id = first.id;
  const stale = agent.get(id);
  const second = owner.update(
    id,
    1,
    {
      title: 'Approved',
      files: { 'report.md': 'Owner edit', 'assets/table.csv': null, 'notes.md': 'Review' },
    },
    'Owner',
  );

  assert.throws(() => agent.update(id, stale.rev, { title: 'Stale' }, 'Agent'), problem(409));
  assert.throws(() => agent.restore(id, stale.rev, 1, 'Agent'), problem(409));
  assert.deepEqual(agent.get(id), second);
  assert.deepEqual(owner.get(id, 1), first);
  assert.deepEqual(owner.history(id, 1), [
    {
      rev: 2,
      author: 'Owner',
      createdAt: second.updatedAt,
      changed: ['assets/table.csv', 'notes.md', 'report.md'],
    },
  ]);

  const restored = agent.restore(id, 2, 1, 'Agent');
  assert.deepEqual(restored, { ...first, rev: 3, updatedAt: restored.updatedAt });
  assert.deepEqual(owner.get(id, 2), second);
  assert.deepEqual(
    owner.history(id).map((x) => x.rev),
    [3, 2, 1],
  );
  assert.deepEqual(
    owner.list({ q: 'Araştırma' }).map((x) => x.id),
    [id],
  );
  assert.throws(() => owner.restore(id, 3, 150, 'Owner'), problem(404));
  assert.equal(owner.get(id).rev, 3);
});

test('validation considers the merged tree and never publishes a partial file edit', (t) => {
  const db = memory(t);
  const first = db.create(draft, 'Agent');
  assert.throws(() => db.update(first.id, 1, { files: { 'report.md': null } }, 'Agent'), problem(400));
  assert.throws(() => db.update(first.id, 1, { files: { assets: 'collision' } }, 'Agent'), problem(400));
  assert.throws(() => db.update(first.id, 1, { files: { 'REPORT.md': 'duplicate' } }, 'Agent'), problem(400));
  assert.throws(() => db.create({ ...draft, files: { '../report.md': '' } }, 'Agent'), problem(400));
  assert.deepEqual(db.get(first.id), first);
  const moved = db.update(
    first.id,
    1,
    { entry: 'other.md', files: { 'report.md': null, 'other.md': 'New' } },
    'Agent',
  );
  assert.equal(moved.files['assets/table.csv'], draft.files['assets/table.csv']);
  assert.deepEqual(db.history(first.id, 1)[0].changed, ['other.md', 'report.md']);
});

test('SQLite write failure rolls back files, history and search. Reopening preserves deduplicated bytes', (t) => {
  const file = database(t);
  const db = new Store(file);
  const audit = new DatabaseSync(file);
  const first = db.create(draft, 'Owner');
  db.update(first.id, 1, { favorite: true }, 'Owner');
  audit.exec(`
    CREATE TRIGGER reject_publish BEFORE UPDATE ON artifacts
    BEGIN SELECT RAISE(ABORT, 'synthetic write failure'); END;
  `);
  assert.throws(
    () => db.update(first.id, 2, { title: 'Leaked', files: { 'new.txt': 'partial' } }, 'Agent'),
    /synthetic write failure/,
  );
  assert.equal(audit.prepare('SELECT count(*) AS n FROM blobs').get()?.n, 2);
  assert.equal(audit.prepare('SELECT count(*) AS n FROM files').get()?.n, 4);
  assert.deepEqual(audit.prepare('PRAGMA foreign_key_check').all(), []);
  audit.close();
  db.close();
  const reopened = new Store(file);
  t.after(() => reopened.close());
  assert.deepEqual(reopened.get(first.id).files, first.files);
  assert.equal(reopened.get(first.id).favorite, true);
  assert.equal(reopened.list({ q: 'Leaked' }).length, 0);
  assert.equal(reopened.history(first.id).length, 2);
});

test('comments keep the revision and target agent. Replies and resolution are bound to one artifact', (t) => {
  const db = memory(t);
  const one = db.create(draft, 'Agent');
  const two = db.create(draft, 'Owner');
  const question = db.comment(one.id, note, 'Owner');
  db.update(one.id, 1, { summary: 'Answered' }, 'Analyst');
  const reply = { ...note, text: 'See the source.', parentId: question.id, agent: '' };
  assert.throws(() => db.comment(two.id, reply, 'Analyst'), problem(404));
  assert.throws(() => db.resolve(two.id, question.id, true), problem(404));
  const answer = db.comment(one.id, reply, 'Analyst');
  assert.equal(question.rev, 1);
  assert.equal(answer.rev, 2);
  assert.deepEqual(db.comments(one.id), [question, answer]);
  assert.deepEqual(db.resolve(one.id, question.id, true), { ...question, resolved: true });
  assert.equal(db.comments(one.id)[0].resolved, true);
  assert.deepEqual(db.resolve(one.id, question.id, false), question);
  assert.deepEqual(db.comments(two.id), []);
  assert.equal(db.history(one.id).length, 2);
});

test('share grants stay pinned independently of edits, restores and archive. Only explicit repin changes the target', (t) => {
  const db = memory(t);
  const one = db.create(draft, 'Agent');
  const two = db.create(draft, 'Agent');
  const link = db.share(one.id, 1, 'token-digest', 'password-digest', null);
  db.update(one.id, 1, { title: 'Draft' }, 'Owner');
  db.restore(one.id, 2, 1, 'Owner');
  db.update(one.id, 3, { archived: true }, 'Owner');
  assert.deepEqual(db.shares(one.id), [link]);
  assert.deepEqual(db.grant('token-digest'), {
    ...link,
    artifactId: one.id,
    passwordHash: 'password-digest',
  });
  assert.throws(() => db.grant(link.id), problem(404));
  assert.throws(() => db.revoke(two.id, link.id, link.accessTag), problem(404));
  assert.throws(() => db.repin(two.id, link.id, 1, link.accessTag), problem(404));
  assert.throws(() => db.repin(one.id, link.id, 100, link.accessTag), problem(404));
  assert.throws(() => db.share(one.id, 100, 'unused', null, null), problem(404));
  assert.equal(db.grant('token-digest').rev, 1);
  const moved = db.repin(one.id, link.id, 2, link.accessTag);
  assert.notEqual(moved.accessTag, link.accessTag);
  assert.deepEqual(moved, { ...link, rev: 2, accessTag: moved.accessTag });
  assert.equal(db.grant('token-digest').rev, 2);
  assert.throws(() => db.revoke(one.id, link.id, link.accessTag), problem(409));
  db.revoke(one.id, link.id, moved.accessTag);
  assert.throws(() => db.grant('token-digest'), problem(404));
  assert.deepEqual(db.shares(one.id), []);
});

test('grants fail closed at the expiry boundary and invalid timestamps are rejected', (t) => {
  const db = memory(t);
  const first = db.create(draft, 'Owner');
  const start = Date.UTC(2026, 0, 1);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  assert.throws(() => db.share(first.id, 1, 'expired', null, new Date(start).toISOString()), problem(400));
  assert.throws(() => db.share(first.id, 1, 'invalid', null, 'unknown'), problem(400));
  db.share(first.id, 1, 'expiring', null, new Date(start + 100).toISOString());
  assert.equal(db.grant('expiring').protected, false);
  t.mock.timers.tick(100);
  assert.throws(() => db.grant('expiring'), problem(404));
});

test('history and comment pagination apply filters before slicing', (t) => {
  const db = memory(t);
  const { id } = db.create(draft, 'Owner');
  const first = db.comment(id, note, 'Owner');
  db.resolve(id, first.id, true);
  const second = db.comment(id, { ...note, text: 'Second' }, 'Owner');
  const third = db.comment(id, { ...note, text: 'Third' }, 'Owner');
  assert.deepEqual(db.comments(id, 1, 0, true), [second]);
  assert.deepEqual(db.comments(id, 1, 1, true), [third]);
  assert.deepEqual(db.comments(id, 1, 2, true), []);
  db.update(id, 1, { title: 'A' }, 'Owner');
  db.update(id, 2, { title: 'B' }, 'Owner');
  assert.deepEqual(
    db.history(id, 1, 1, 1).map((x) => x.rev),
    [2],
  );
  assert.deepEqual(db.history(id, 1, 1, 2), []);
  assert.throws(() => db.history(id, 0, -1), problem(400));
  assert.throws(() => db.comments(id, 201), problem(400));
});

test('agent inbox filters open questions across active artifacts and keeps the question revision', (t) => {
  const db = memory(t);
  const first = db.create(draft, 'Owner');
  const second = db.create({ ...draft, title: 'Client work', space: 'Client' }, 'Owner');
  const pending = db.comment(first.id, note, 'Owner');
  db.comment(first.id, { ...note, parentId: pending.id, text: 'A reply' }, 'Analyst');
  db.comment(first.id, { ...note, agent: '', text: 'A note' }, 'Owner');
  const other = db.comment(second.id, { ...note, agent: 'Writer' }, 'Owner');
  const next = db.comment(second.id, { ...note, agent: ' ANALYST ' }, 'Owner');
  db.update(first.id, 1, { title: 'Current title' }, 'Owner');

  const item = { ...pending, artifactId: first.id, title: 'Current title' };
  const secondItem = { ...next, artifactId: second.id, title: second.title };
  assert.deepEqual(db.inbox('analyst'), [item, secondItem]);
  assert.deepEqual(db.inbox('ANALYST', 1, 1), [secondItem]);
  assert.deepEqual(db.inbox('Writer'), [{ ...other, artifactId: second.id, title: second.title }]);
  assert.deepEqual(db.inbox(''), []);
  assert.deepEqual(db.inbox('Unknown'), []);
  assert.throws(() => db.inbox('Analyst', 201), problem(400));
  assert.throws(() => db.inbox('Analyst', 1, -1), problem(400));

  db.update(first.id, 2, { archived: true }, 'Owner');
  assert.deepEqual(db.inbox('Analyst', 1), [secondItem]);
  db.resolve(second.id, next.id, true);
  assert.deepEqual(db.inbox('Analyst'), []);
  db.update(first.id, 3, { archived: false }, 'Owner');
  assert.deepEqual(db.inbox('Analyst'), [item]);
  db.resolve(second.id, next.id, false);
  assert.deepEqual(db.inbox('Analyst'), [item, secondItem]);
});

test('agent inbox returns a bounded first page without consuming questions', (t) => {
  const db = memory(t);
  const { id } = db.create(draft, 'Owner');
  const ids = Array.from({ length: 11 }, () => db.comment(id, note, 'Owner').id);
  assert.deepEqual(
    db.inbox('ANALYST').map((item) => item.id),
    ids.slice(0, 10),
  );
  assert.deepEqual(
    db.inbox('Analyst', 10, 10).map((item) => item.id),
    ids.slice(10),
  );
  db.resolve(id, ids[0], true);
  assert.deepEqual(
    db.inbox('analyst').map((item) => item.id),
    ids.slice(1),
  );
});

test('expired links require a fresh policy and cannot modify another artifact', (t) => {
  const db = memory(t);
  const first = db.create(draft, 'Owner');
  const second = db.create(draft, 'Owner');
  const start = Date.UTC(2026, 0, 1);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const expiresAt = new Date(start + 100).toISOString();
  const share = db.share(first.id, 1, 'expiring', 'password-digest', expiresAt);
  t.mock.timers.tick(100);
  assert.throws(() => db.grant('expiring'), problem(404));
  assert.throws(() => db.protect(second.id, share.id, share.accessTag, null, null), problem(404));
  assert.throws(() => db.protect(first.id, share.id, share.accessTag, null, expiresAt), problem(400));
  const updated = db.protect(first.id, share.id, share.accessTag, undefined, null);
  assert.equal(updated.protected, true);
  assert.equal(db.grant('expiring').passwordHash, 'password-digest');
  assert.equal(updated.rev, 1);
});
