import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { parseGrid } from '../src/grid.js';
import { registerSheetRead, registerSheetEdit } from '../src/sheet.js';
import { Store } from '../src/store.js';

const files = {
  'main.csv': 'Label,Value,Formula,Other\r\n"A, B",001,=SUM(A1:A2),keep\r\n"two\nlines",2\r\n',
  'tabs/second.TSV': 'id\tstate\n01\t"two\tcolumns"',
  'note.md': '# private note',
  'invalid.csv': '"unterminated',
  'binary.csv': 'data:text/csv;base64,YQ==',
  'big.csv': 'a,' + '界'.repeat(6000),
};

async function fixture(t: TestContext) {
  const store = new Store(':memory:');
  const server = new McpServer({ name: 'sheets', version: '1' });
  const client = new Client({ name: 'tests', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close();
    await server.close();
    store.close();
  });
  registerSheetRead(server, store);
  registerSheetEdit(server, store, 'Analyst');
  await server.connect(b);
  await client.connect(a);
  const draft = { title: 'Budget', summary: '', space: 'Home', sources: [], entry: 'main.csv', files };
  const { id } = store.create({ ...draft, kind: 'sheets' }, 'Owner');
  async function call(name: string, input: Record<string, unknown>, failure?: number | true) {
    const response = await client.callTool({ name, arguments: { id, ...input } });
    assert.equal(Boolean(response.isError), Boolean(failure));
    const text = (response.content as { text: string }[])[0].text;
    if (failure === true) return;
    const output = JSON.parse(text);
    if (failure) assert.equal(output.status, failure, text);
    return output;
  }
  return { store, id, draft, call };
}

test('sheet tools exchange raw rectangles and save one revision preserving surrounding cells', async (t) => {
  const { store, id, call } = await fixture(t);
  const read = await call('sheet_read', { range: 'a2:C3' });
  assert.deepEqual(read, {
    id,
    path: 'main.csv',
    range: 'A2:C3',
    rev: 1,
    values: [
      ['A, B', '001', '=SUM(A1:A2)'],
      ['two\nlines', '2', ''],
    ],
  });
  const values = [
    ['3', '=SUM(B2:B3)'],
    ['', 'a"b,\nc'],
  ];
  const edit = await call('sheet_edit', { cell: 'B2', baseRev: read.rev, values });
  assert.deepEqual(edit, { id, path: 'main.csv', cell: 'B2', rev: 2, rows: 2, columns: 2 });
  assert.deepEqual((await call('sheet_read', { range: 'B2:C3' })).values, values);
  const current = store.get(id);
  assert.equal(current.author, 'Analyst');
  assert.deepEqual(parseGrid(current.files['main.csv']), [
    ['Label', 'Value', 'Formula', 'Other'],
    ['A, B', ...values[0], 'keep'],
    ['two\nlines', ...values[1]],
  ]);
  assert.deepEqual(store.get(id, 1).files, files);
  assert.deepEqual(store.history(id)[0].changed, ['main.csv']);
});

test('sheet tools keep tab delimiters and can extend to the last legal cell', async (t) => {
  const { id, store, call } = await fixture(t);
  const path = 'tabs/second.TSV';
  await call('sheet_edit', { path, cell: 'iv10000', values: [['x\ty']], baseRev: 1 });
  assert.deepEqual((await call('sheet_read', { path, range: 'IU9999:IV10000' })).values, [
    ['', ''],
    ['', 'x\ty'],
  ]);
  assert.deepEqual((await call('sheet_read', { path, range: 'A2:B2' })).values, [['01', 'two\tcolumns']]);
  assert.equal(store.get(id).files['main.csv'], files['main.csv']);
  assert.deepEqual((await call('sheet_read', { path, range: 'IV10000' })).values, [['x\ty']]);
});

test('sheet edits refuse stale revisions after a human change to another file', async (t) => {
  const { store, id, call } = await fixture(t);
  const { rev } = await call('sheet_read', { range: 'B1' });
  store.update(id, rev, { files: { 'note.md': 'Human change' } }, 'Owner');
  await call('sheet_edit', { cell: 'B1', baseRev: rev, values: [['stale']] }, 409);
  assert.equal(store.head(id), 2);
  assert.deepEqual(store.get(id).files, { ...files, 'note.md': 'Human change' });
});

test('sheet tools enforce shapes, bounds and byte budgets without touching the head', async (t) => {
  const { store, id, call } = await fixture(t);
  for (const range of ['A0', 'B1:A1', 'A2:A1', 'A1:', 'A1:B2:C3', 'IW1', 'A10001', '1A'])
    await call('sheet_read', { range }, 400);
  assert.equal((await call('sheet_read', { range: 'A1:IV1' })).values[0].length, 256);
  await call('sheet_read', { range: 'A1:A257' }, 413);
  await call('sheet_read', { range: 'B1', path: 'big.csv' }, 413);
  const input = { cell: 'A1', baseRev: 1 };
  await call('sheet_edit', { ...input, values: [['x'], ['a', 'b']] }, 400);
  await call('sheet_edit', { ...input, values: [['界'.repeat(6000)]] }, 413);
  await call('sheet_edit', { ...input, values: Array(17).fill(Array(16).fill('')) }, 413);
  await call('sheet_edit', { ...input, cell: 'IV1', values: [['a', 'b']] }, 400);
  for (const values of [[], [[]], [[42]], [null]]) await call('sheet_edit', { ...input, values }, true);
  assert.equal(store.head(id), 1);
});

test('sheet tools reject unknown paths, invalid text and other artifact kinds', async (t) => {
  const { store, draft, id, call } = await fixture(t);
  const data = store.create({ ...draft, kind: 'data' }, 'Owner');
  await call('sheet_read', { id: data.id, range: 'A1' }, 400);
  await call('sheet_read', { range: 'A1', path: 'missing.csv' }, 404);
  await call('sheet_read', { range: 'A1', path: '../test.csv' }, true);
  for (const path of ['note.md', 'invalid.csv', 'binary.csv'])
    await call('sheet_edit', { path, cell: 'A1', baseRev: 1, values: [['x']] }, 400);
  assert.equal(store.head(id), 1);
});
