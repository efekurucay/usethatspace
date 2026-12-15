import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { backupWorkspace } from '../src/backup.js';
import { Store } from '../src/store.js';

function fixture(t: TestContext) {
  const dir = mkdtempSync(fileURLToPath(new URL('./backup.sqlite-', import.meta.url)));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, file: join(dir, 'workspace.sqlite'), out: join(dir, 'copy.sqlite') };
}

test('backup CLI copies committed workspace state while the owner connection is open', (t) => {
  const { file, out } = fixture(t);
  const owner = new Store(file);
  t.after(() => owner.close());
  const first = owner.create(
    {
      kind: 'docs',
      entry: 'notes.md',
      files: { 'notes.md': 'One' },
      title: 'Notes',
      space: 'Test',
      summary: '',
      sources: [],
    },
    'Agent',
  );
  const link = owner.share(first.id, 1, 'digest', null, null);
  const second = owner.update(first.id, 1, { files: { 'notes.md': 'Two' } }, 'Owner');
  const comment = owner.comment(first.id, { anchor: '', text: 'Check', parentId: null, agent: '' }, 'Owner');
  const cli = fileURLToPath(new URL('../src/backup.ts', import.meta.url));
  const result = spawnSync(process.execPath, ['--import', 'tsx', cli, out], {
    encoding: 'utf8',
    env: { ...process.env, UTS_DB: file },
  });
  assert.equal(result.status, 0, result.stderr);
  if (process.platform !== 'win32') assert.equal(statSync(out).mode & 0o777, 0o600);

  owner.revoke(first.id, link.id, link.accessTag);
  owner.update(first.id, 2, { files: { 'notes.md': 'Three' } }, 'Owner');
  const restored = new Store(out);
  t.after(() => restored.close());
  assert.deepEqual(restored.get(first.id), second);
  assert.deepEqual(restored.get(first.id, 1), first);
  assert.equal(restored.list({ q: 'Notes' })[0].rev, 2);
  assert.deepEqual(restored.comments(first.id), [comment]);
  assert.equal(restored.grant('digest').rev, 1);
});

test('a destination collision never replaces data, even for concurrent commands', async (t) => {
  const { dir, file, out } = fixture(t);
  new Store(file).close();
  writeFileSync(out, 'must survive');
  await assert.rejects(backupWorkspace(file, out), { code: 'EEXIST' });
  assert.equal(readFileSync(out, 'utf8'), 'must survive');
  await assert.rejects(backupWorkspace(file, file), { code: 'EEXIST' });

  const raced = join(dir, 'race.sqlite');
  const results = await Promise.allSettled([backupWorkspace(file, raced), backupWorkspace(file, raced)]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(readdirSync(dir).length, 3);
  new Store(raced).close();
});

test('invalid sources leave no empty workspace or temporary files behind', async (t) => {
  const { dir, file, out } = fixture(t);
  await assert.rejects(backupWorkspace(file, out));
  assert.deepEqual(readdirSync(dir), []);
  new DatabaseSync(file).close();
  await assert.rejects(backupWorkspace(file, out));
  assert.deepEqual(readdirSync(dir), ['workspace.sqlite']);
});

test('foreign key damage aborts backup before creating the destination', async (t) => {
  const { dir, file, out } = fixture(t);
  new Store(file).close();
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = OFF; INSERT INTO artifacts (id, head) VALUES ('unlinked',1)");
  db.close();
  await assert.rejects(backupWorkspace(file, out), /failed SQLite validation/);
  assert.deepEqual(readdirSync(dir), ['workspace.sqlite']);
});
