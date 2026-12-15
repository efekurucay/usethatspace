import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readForm, slots } from '../src/responses.js';
import { kinds } from '../src/model.js';
import { validateDraft } from '../src/validate.js';
import { parseGrid, printGrid, tableFor, readData, convertData } from '../web/editors/data.js';
import { calculator, columnName } from '../web/editors/formula.js';
import { outline, splitSlides } from '../web/editors/outline.js';
import { parseShapes, parseTheme, contrast } from '../web/editors/shapes.js';
import { templates } from '../web/editors/templates.js';

test('each template can become a private draft and open in its editor', () => {
  for (const kind of kinds) {
    const base = templates[kind];
    validateDraft({ ...base, kind, space: 'Samples', summary: '', sources: [] });
    const text = base.files[base.entry];
    assert.ok(text.length > 0);
    if (kind === 'poll' || kind === 'availability') {
      assert.equal(base.entry, 'responses.json');
      const form = readForm(text, kind);
      assert.equal(form.type, kind);
      if (form.type === 'poll') assert.deepEqual(slots(form), form.options);
      else {
        assert.equal(form.dates.length, 3);
        assert.equal(slots(form).length, 36);
        for (const day of form.dates) {
          const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
          assert.ok(weekday > 0 && weekday < 6);
        }
      }
    }
    if (kind === 'design') assert.ok(parseShapes(text).length > 1);
    if (kind === 'whiteboard') {
      assert.equal(base.entry, 'board.excalidraw');
      const board = JSON.parse(text);
      assert.equal(board.type, 'excalidraw');
      assert.equal(board.version, 2);
      const ids = new Set(board.elements.map((item: { id: string }) => item.id));
      assert.equal(ids.size, board.elements.length);
      for (const item of board.elements) {
        for (const binding of item.boundElements ?? []) assert.ok(ids.has(binding.id));
        if (item.type === 'arrow') {
          assert.ok(ids.has(item.startBinding.elementId));
          assert.ok(ids.has(item.endBinding.elementId));
        }
      }
    }
    if (kind === 'design-system') assert.equal(parseTheme(text).font, 'serif');
    if (kind === 'sheets') assert.equal(calculator(parseGrid(text))(4, 3), 6080);
    if (kind === 'dashboard') assert.equal(tableFor(base.entry, text).length, 7);
    if (kind === 'data') assert.ok(Array.isArray(readData(base.entry, text)));
    if (kind === 'mindmap') assert.equal(outline(text)[0].children.length, 3);
    if (kind === 'slides') assert.equal(splitSlides(text).length, 4);
  }
});

test('CSV and TSV edits preserve quotes, multiline text, empty rows and leading zeros', () => {
  const grid = [['North, east', '003'], ['Quote "yes"', 'one\ntwo'], ['']];
  for (const delimiter of [',', '\t']) {
    assert.deepEqual(parseGrid(printGrid(grid, delimiter), delimiter), grid);
  }
  assert.deepEqual(parseGrid('name,"hello"\r\nworld,42\r\n'), [
    ['name', 'hello'],
    ['world', '42'],
  ]);
  assert.throws(() => parseGrid('"unclosed'));
  assert.throws(() => parseGrid('x\n'.repeat(10_001)), /10,000/);
  assert.throws(() => parseGrid(Array(257).fill('x').join(',')), /256/);
});

test('only supported arithmetic and ranges are evaluated, circular references fail closed', () => {
  const value = calculator([
    ['2', '4', '=A1+b1*3', '=(A1+B1)*-2', '=A1/0'],
    ['6', '8', '=SUM(A1:B2)', '=AVERAGE(A1:B2)', '=MAX(A1:B2)-MIN(A1:B2)'],
    ['text', '', '=count(A1:B3)', '=A3+B3', '=Z9'],
    ['=B4', '=A4', '=SUM(C4:C4)', '=alert(1)', '=1+2x'],
    ['=1'.padEnd(513, '+')],
  ]);
  assert.deepEqual([value(0, 2), value(0, 3), value(0, 4)], [14, -12, '#DIV/0!']);
  assert.deepEqual([value(1, 2), value(1, 3), value(1, 4)], [20, 5, 6]);
  assert.deepEqual([value(2, 2), value(2, 3), value(2, 4)], [4, '#VALUE!', '#REF!']);
  assert.deepEqual([value(3, 0), value(3, 1), value(3, 2)], ['#CYCLE!', '#CYCLE!', '#CYCLE!']);
  assert.match(String(value(3, 3)), /^#/);
  assert.match(String(value(3, 4)), /^#/);
  assert.equal(value(4, 0), '#LIMIT!');
  assert.deepEqual([0, 25, 26, 51, 52, 255].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'IV']);
});

test('formulas resolve exact CSV and TSV paths and evaluate each formula in its own tab', () => {
  const value = calculator(
    [
      ["='Sales 2026.csv'!b2", "=sum('Sales 2026.csv'!B2:B4)", "='Sales 2026.csv'!A2"],
      ["='Q1/İpek''s.tsv'!B1*2", "='sales 2026.csv'!B2", "='Budget.csv'!A1+1"],
    ],
    'Budget.csv',
    {
      'Sales 2026.csv': "City,Count\nİzmir,4\nAnkara,=B2*2\nBursa,='Q1/İpek''s.tsv'!B1",
      "Q1/İpek's.tsv": '5\t=A1+1',
    },
  );
  assert.deepEqual([value(0, 0), value(0, 1), value(0, 2)], [4, 18, 'İzmir']);
  assert.deepEqual([value(1, 0), value(1, 1), value(1, 2)], [12, '#REF!', 5]);
});

test('cross-tab cycles, invalid sources and excessive ranges fail inside the affected cell', () => {
  const value = calculator(
    [
      ["=SUM('Loop.tsv'!A1:A1)", "='Binary.csv'!A1", "='Broken.csv'!A1", "='Secret.txt'!A1"],
      ["='Missing.csv'!A1", "='Loop.tsv'A1", "='Large.csv'!A1;alert(1)", "='https://example.org/x.csv'!A1"],
      ["=SUM('Large.csv'!A1:B5001)", '=2+3', '=' + '-'.repeat(130) + '1', "='Long.tsv'!A1"],
    ],
    'Main.csv',
    {
      'Loop.tsv': "='Main.csv'!A1",
      'Binary.csv': 'data:text/csv;base64,MQ==',
      'Broken.csv': '"unclosed',
      'Secret.txt': '42',
      'Large.csv': '1,2\n'.repeat(5001),
      'Long.tsv': 'x'.repeat(4097),
    },
  );
  assert.deepEqual(
    [value(0, 0), value(0, 1), value(0, 2), value(0, 3)],
    ['#CYCLE!', '#REF!', '#REF!', '#REF!'],
  );
  assert.deepEqual(
    [value(1, 0), value(1, 1), value(1, 2), value(1, 3)],
    ['#REF!', '#FORMULA!', '#FORMULA!', '#REF!'],
  );
  assert.deepEqual(
    [value(2, 0), value(2, 2), value(2, 3), value(2, 1)],
    ['#LIMIT!', '#LIMIT!', '#LIMIT!', 5],
  );
});

test('data readers handle structured formats and reject unsafe expansion', () => {
  assert.deepEqual(readData('stats.yml', 'items:\n  - abc\n  - xyz'), { items: ['abc', 'xyz'] });
  assert.deepEqual(readData('stats.xml', '<stats><item>12</item></stats>'), { stats: { item: '12' } });
  assert.throws(() => readData('data.xml', '<!DOCTYPE test><test/>'), /disabled/);
  assert.throws(() => readData('data.xml', '<test></broken>'), /XML/);
  assert.throws(() => readData('data.yaml', 'a: &a [1,2]\nb: *a'));
  assert.throws(() => readData('data.json', '{'));
  assert.throws(() => tableFor('stats.csv', 'a,b\n1'), /column count/);
  assert.deepEqual(tableFor('stats.json', '[{"a":42},{"b":"text"}]'), [
    ['a', 'b'],
    ['42', ''],
    ['', 'text'],
  ]);
  assert.match(convertData('stats.json', '[{"a":"=2+2"}]', 'csv'), /'=2\+2/);
  assert.deepEqual(JSON.parse(convertData('stats.yml', 'count: 3', 'json')), { count: 3 });
});

test('slides preserve separators inside fences and mind maps retain hierarchy', () => {
  const fence = '```';
  const slides = ['# Intro', fence + '\n---\n' + fence, '# End'];
  assert.deepEqual(splitSlides(slides.join('\n---\n')), slides);
  const tree = outline('# Plan\n- Work\n  - Test\n- Share\n## Learn\n- Follow-up');
  assert.deepEqual(
    tree[0].children.map((x) => x.name),
    ['Work', 'Share', 'Learn'],
  );
  assert.equal(tree[0].children[0].children[0].name, 'Test');
  assert.throws(() => outline('- section\n'.repeat(501)), /500/);
});

test('canvas and theme fields reject arbitrary markup, styles and unexpected keys', () => {
  const shape = { type: 'rect', x: 1, y: 10, width: 100, height: 100, color: '#000000' };
  assert.deepEqual(parseShapes(JSON.stringify([shape])), [shape]);
  for (const invalid of [
    { color: 'url(https://example.com)' },
    { onclick: 'run' },
    { type: 'script' },
    { width: -100 },
  ]) {
    assert.throws(() => parseShapes(JSON.stringify([{ ...shape, ...invalid }])));
  }
  assert.throws(() => parseTheme('{"font":"url(https://example.com)"}'));
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#123456', '#123456'), 1);
});

test('Mermaid renders a self-contained image or falls back to source', async () => {
  const { diagramImage } = await import('../web/editors/diagram.js');
  const image = await diagramImage('flowchart LR\n A --> B');
  assert.ok(image && image.startsWith('data:image/svg+xml;'));
  assert.doesNotMatch(decodeURIComponent(image), /googleapis|@import/);
  assert.equal(await diagramImage('pie\n  "Work" : 10'), null);
  assert.equal(await diagramImage('flowchart LR\n A --> B\n click A "https://example.com"'), null);
  assert.equal(await diagramImage('flowchart LR\n' + 'A --> B\n'.repeat(100)), null);
});
