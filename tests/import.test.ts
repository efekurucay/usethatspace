import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { bundle } from '../src/export.js';
import { MAX_BUNDLE_BYTES, unpack } from '../src/import.js';
import { Problem, type Draft } from '../src/model.js';
import { Store } from '../src/store.js';

const draft: Draft = {
  title: 'City report',
  kind: 'docs',
  space: 'Research',
  entry: 'doc.md',
  summary: 'Market size',
  sources: ['https://example.org/study'],
  files: {
    'doc.md': '\uFEFF# Plan\r\n\0end',
    'assets/İzmir.png': 'data:image/png;base64,AQID/w==',
    'empty.txt': '',
  },
};
const { files, ...fields } = draft;
const metadata = { ...fields, id: randomUUID(), rev: 3, binary: {} };
function archive(overrides: object = {}, files: Record<string, Uint8Array> = {}) {
  return zipSync(
    {
      'artifact.json': Buffer.from(JSON.stringify({ ...metadata, ...overrides })),
      'files/doc.md': Buffer.from('Hello'),
      ...files,
    },
    { level: 0 },
  );
}
function rejected(input: Uint8Array, expected = 400) {
  assert.throws(
    () => unpack(input),
    (e: unknown) => e instanceof Problem && e.status === expected,
  );
}

test('round trip preserves paths, exact UTF-8 text, binary bytes and citations but forks private work', (t) => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const original = store.create(draft, 'agent');
  store.share(original.id, 1, 'token-digest', null, null);
  store.comment(original.id, { text: 'Private', anchor: '', agent: '', parentId: null }, 'owner');
  const updated = store.update(original.id, 1, { favorite: true, archived: true }, 'owner');
  assert.equal(store.head(original.id), 2);
  const bytes = bundle(updated);
  const padded = Buffer.concat([Buffer.from('skip'), bytes, Buffer.from('end')]);
  const recovered = unpack(padded.subarray(4, 4 + bytes.length));
  assert.deepEqual(recovered, draft);
  const copy = store.create(recovered, 'owner');
  assert.notEqual(copy.id, original.id);
  assert.equal(store.head(copy.id), 1);
  assert.equal(copy.author, 'owner');
  assert.equal(copy.favorite, false);
  assert.equal(copy.archived, false);
  assert.deepEqual(store.comments(copy.id), []);
  assert.deepEqual(store.shares(copy.id), []);
  assert.throws(
    () => store.head(randomUUID()),
    (e: unknown) => e instanceof Problem && e.status === 404,
  );
});

test('manifest data cannot add permissions, refer to absent assets or override the file map', () => {
  rejected(archive({ shares: ['not allowed'] }));
  rejected(archive({ archived: false }));
  rejected(archive({ files }));
  rejected(archive({ binary: { 'missing.png': 'image/png' } }));
  rejected(archive({ binary: { 'doc.md': 'invalid mime' } }));
  rejected(archive({ entry: 'unavailable.md' }));
  rejected(archive({ id: 'bad' }));
  rejected(archive({ rev: -1 }));
  rejected(archive({}, { 'files/doc.md': Buffer.from([0xc0, 0x80]) }));
  rejected(archive({}, { 'files/doc.md': Buffer.from('data:image/png;base64,AA==') }));
  rejected(archive({}, { 'artifact.json': Buffer.from('not JSON') }));
});

test('reject unsafe archive paths, case and Unicode collisions and excess entry count', () => {
  for (const name of [
    'extra.txt',
    'files/../notes.md',
    'files/DOc.md',
    'files/.secret',
    'files/doc.md/extra',
    'files/a\\b',
    'files/constructor',
    'files//extra',
  ]) {
    rejected(archive({}, { [name]: Buffer.from('x') }));
  }
  rejected(archive({}, { 'files/é': Buffer.from('x'), 'files/e\u0301': Buffer.from('y') }));
  const extra = Object.fromEntries(
    Array.from({ length: 99 }, (_, i) => [`files/${i}.txt`, new Uint8Array(0)]),
  );
  assert.equal(Object.keys(unpack(archive({}, extra)).files).length, 100);
  rejected(archive({}, { ...extra, 'files/overflow': new Uint8Array(0) }));
});

test('damaged or compressed entries never become work', () => {
  rejected(new Uint8Array(0));
  rejected(archive().slice(0, -1));
  rejected(
    zipSync(
      { 'artifact.json': Buffer.from(JSON.stringify(metadata)), 'files/doc.md': Buffer.from('Hello') },
      { level: 6 },
    ),
  );
  const changed = Buffer.from(archive());
  changed[changed.indexOf('Hello')] ^= 1;
  rejected(changed);
  const brokenName = Buffer.from(archive());
  brokenName[brokenName.indexOf('files/doc.md')] ^= 1;
  rejected(brokenName);
  const duplicate = Buffer.from(archive({}, { 'files/alt.md': Buffer.from('Second') }));
  Buffer.from('files/doc.md').copy(duplicate, duplicate.indexOf('files/alt.md'));
  Buffer.from('files/doc.md').copy(duplicate, duplicate.lastIndexOf('files/alt.md'));
  rejected(duplicate);
});

test('limit both raw upload bytes and the expanded base64 representation', () => {
  rejected(new Uint8Array(MAX_BUNDLE_BYTES + 1), 413);
  rejected(
    archive({ binary: { 'media.png': 'image/png' } }, { 'files/media.png': new Uint8Array(8 * 1024 * 1024) }),
    413,
  );
});
