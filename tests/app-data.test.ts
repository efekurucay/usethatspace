import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.js';
import { dataLimit } from '../src/app-data.js';
import { Problem, type Draft } from '../src/model.js';
import { bundle } from '../src/export.js';
import { unpack } from '../src/import.js';

const draft: Draft = {
  kind: 'html',
  title: 'Ledger',
  entry: 'index.html',
  space: 'Private',
  files: { 'index.html': '<p>Ledger</p>' },
  summary: '',
  sources: [],
};
const fails = (status: number) => (e: unknown) => e instanceof Problem && e.status === status;

test('app data survives restart and source restore, while copies, exports and other artifacts stay separate', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'space-state-'));
  const db = join(dir, 'workspace.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new Store(db);
  const a = store.create(draft, 'me');
  const value = { rows: ['Başlangıç', 42, false, null], nested: { n: 1 } };
  assert.deepEqual(store.readData(a.id, 1), { version: 0, value: null });
  store.writeData(a.id, 1, 0, value);
  assert.equal(store.head(a.id), 1);
  store.close();
  const reopened = new Store(db);
  try {
    assert.deepEqual(reopened.readData(a.id, 1), { version: 1, value });
    const copy = reopened.create(unpack(bundle(reopened.get(a.id))), 'me');
    assert.deepEqual(reopened.readData(copy.id, 1), { version: 0, value: null });
    const other = reopened.create({ ...draft, kind: 'docs' }, 'me');
    assert.throws(() => reopened.writeData(other.id, 1, 0, {}), fails(404));
    reopened.update(a.id, 1, { title: 'Different' }, 'agent');
    assert.throws(() => reopened.readData(a.id, 1), fails(409));
    assert.throws(() => reopened.writeData(a.id, 1, 1, null), fails(409));
    reopened.restore(a.id, 2, 1, 'me');
    assert.deepEqual(reopened.readData(a.id, 3), { version: 1, value });
  } finally {
    reopened.close();
  }
});

test('two app windows cannot overwrite each other or exceed a JSON quota', (t) => {
  const db = new Store(':memory:');
  t.after(() => db.close());
  const { id } = db.create(draft, 'owner');
  assert.throws(() => db.writeData(id, 1, 0, undefined), fails(400));
  assert.throws(() => db.writeData(id, 1, 0, 'é'.repeat(dataLimit / 2)), fails(413));
  db.writeData(id, 1, 0, 'saved');
  assert.throws(() => db.writeData(id, 1, 0, 'stale'), fails(409));
  assert.deepEqual(db.writeData(id, 1, 1, null), { version: 2, value: null });
  assert.throws(() => db.writeData(id, 1, 0, 'stale'), fails(409));
});
