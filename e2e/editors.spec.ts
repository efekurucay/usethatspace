import { test, expect, type Page } from '@playwright/test';
import type { Kind } from '../src/model.js';
import { templates } from '../web/editors/templates.js';

async function open(page: Page, kind: Kind, files = templates[kind].files) {
  const login = await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN! } });
  expect(login.ok()).toBeTruthy();
  const created = await page.request.post('/api/artifacts', {
    data: {
      ...templates[kind],
      files,
      kind,
      space: 'Editor tests',
      summary: '',
      sources: [],
    },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto('/a/' + id);
  return page.locator('.uts-editor');
}

async function persist(page: Page) {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved · r2')).toBeVisible();
  await page.reload();
}

test('Markdown renders diagrams locally and avoids external image requests', async ({ page }) => {
  const editor = await open(page, 'docs');
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https:')) requests.push(request.url());
  });
  await editor.getByText('Edit Markdown').click();
  await editor
    .getByLabel('Markdown')
    .fill(
      '# Findings\n\n![not loaded](https://example.com/image.jpg)\n\n```mermaid\ngraph LR\n A --> B\n```',
    );
  await expect(editor.getByAltText('Mermaid diagram')).toBeVisible();
  expect(
    await editor.getByAltText('Mermaid diagram').evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
  expect(requests).toEqual([]);
  await persist(page);
  await expect(editor.getByRole('heading', { name: 'Findings' })).toBeVisible();
});

test('only editable document tasks update the correct Markdown line', async ({ page }) => {
  const editor = await open(page, 'docs');
  await editor.getByText('Edit Markdown').click();
  const source = editor.getByLabel('Markdown');
  await source.fill('# Plan\n\n- [ ] Check\n  - [ ] Check\n- [x] Finish');
  await editor.getByRole('checkbox').nth(1).check();
  await expect(source).toHaveValue('# Plan\n\n- [ ] Check\n  - [x] Check\n- [x] Finish');
  await persist(page);
  await expect(editor.getByRole('checkbox').nth(1)).toBeChecked();
  const share = await page.request.post(
    new URL(page.url()).pathname.replace('/a/', '/api/artifacts/') + '/shares',
    { data: { rev: 2 } },
  );
  const { token } = await share.json();
  await page.goto('/s#' + token);
  await expect(editor.getByRole('checkbox').nth(1)).toBeDisabled();
});

test('slide author can insert, move and revisit a slide', async ({ page }) => {
  const editor = await open(page, 'slides');
  await editor.getByRole('button', { name: 'Slide', exact: true }).click();
  await editor.getByLabel('Slide Markdown').fill('# Pilot plan');
  await editor.getByTitle('Move earlier').click();
  await persist(page);
  await expect(editor.getByRole('heading', { name: 'Pilot plan' })).toBeVisible();
  await editor.getByTitle('Next slide').click();
  await expect(editor.getByRole('heading', { name: 'From idea to field test' })).toBeVisible();
});

test('mind maps follow the outline and collapse subtrees', async ({ page }) => {
  const editor = await open(page, 'mindmap');
  await editor.getByText('Edit outline').click();
  await editor.getByLabel('Mind map outline').fill('# Root\n- Branch\n  - Unique leaf');
  await persist(page);
  await expect(editor.getByText('Unique leaf')).toBeVisible();
  await editor.getByRole('button', { name: /Branch/ }).click();
  await expect(editor.getByText('Unique leaf')).not.toBeVisible();
});

test('sheet edits recalculate and preserve additional tabs', async ({ page }) => {
  const editor = await open(page, 'sheets');
  await editor.getByLabel('B2', { exact: true }).fill('200');
  await expect(editor.getByLabel('D5', { exact: true })).toHaveValue('6880');
  await editor.getByTitle('Add sheet').click();
  await editor.getByLabel('A1', { exact: true }).fill('Another tab');
  await persist(page);
  await expect(editor.getByLabel('D5', { exact: true })).toHaveValue('6880');
  await editor.getByText('Sheet 2').click();
  await expect(editor.getByLabel('A1', { exact: true })).toHaveValue('Another tab');
});

test('cross-tab totals recalculate after editing a linked CSV and survive reload', async ({ page }) => {
  const editor = await open(page, 'sheets', {
    'Budget.csv': "='Sales 2026.csv'!B2,=SUM('Sales 2026.csv'!B2:B4)",
    'Sales 2026.csv': "Region,Units\nNorth,2\nSouth,=B2+1\nWest,='Orders.tsv'!B1",
    'Orders.tsv': '2\t=A1*2',
  });
  const first = editor.getByLabel('A1', { exact: true });
  const total = editor.getByLabel('B1', { exact: true });
  await expect(first).toHaveValue('2');
  await expect(total).toHaveValue('9');
  await editor.getByRole('button', { name: 'Sales 2026', exact: true }).click();
  await editor.getByLabel('B2', { exact: true }).fill('5');
  await editor.getByRole('button', { name: 'Budget', exact: true }).click();
  await expect(first).toHaveValue('5');
  await expect(total).toHaveValue('15');
  await persist(page);
  await expect(total).toHaveValue('15');
  await total.focus();
  await expect(editor.getByLabel('Formula')).toHaveValue("=SUM('Sales 2026.csv'!B2:B4)");
});

test('quoted newlines survive edits in both the sheet and formula bar', async ({ page }) => {
  const editor = await open(page, 'sheets', {
    'Budget.csv': 'Description,Units\r\n"First\r\nSecond",003\r\nLast,009',
  });
  const cell = editor.getByLabel('A2', { exact: true });
  const formula = editor.getByLabel('Formula');
  await expect(cell).toHaveValue('First\nSecond');
  await cell.focus();
  await cell.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await cell.press('Shift+Enter');
  await page.keyboard.insertText('Third');
  await expect(formula).toHaveValue('First\nSecond\nThird');
  await formula.focus();
  await formula.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 0));
  await page.keyboard.insertText('Start\n');
  await expect(cell).toHaveValue('Start\nFirst\nSecond\nThird');
  await cell.press('Enter');
  await expect(editor.getByLabel('A3', { exact: true })).toBeFocused();
  await persist(page);
  await expect(cell).toHaveValue('Start\nFirst\nSecond\nThird');
  await expect(editor.getByLabel('B2', { exact: true })).toHaveValue('003');
  await expect(editor.getByLabel('A3', { exact: true })).toHaveValue('Last');
});

test('sheets reject binary tabs and edits that would turn a CSV into a data URL', async ({ page }) => {
  const editor = await open(page, 'sheets', {
    'Budget.csv': 'data:text/csv;base64,QSxC',
    'Plain.csv': 'Item,QSxC',
  });
  await expect(editor.getByRole('alert')).toContainText('Base64');
  await expect(editor.getByLabel('Formula')).toHaveCount(0);
  const first = editor.getByLabel('A1', { exact: true });
  await expect(first).toHaveCount(0);
  await editor.getByRole('button', { name: 'Plain', exact: true }).click();
  await first.fill('data:text/csv;base64');
  await expect(editor.getByRole('alert')).toContainText('binary data URL');
  await expect(first).toHaveValue('Item');
  await first.fill('Product');
  await persist(page);
  await expect(editor.getByRole('alert')).toContainText('Base64');
  await editor.getByRole('button', { name: 'Plain', exact: true }).click();
  await expect(first).toHaveValue('Product');
});

test('dashboards filter the full dataset and switch metrics', async ({ page }) => {
  const editor = await open(page, 'dashboard');
  await editor.getByLabel('Filter dashboard').fill('June');
  await editor.getByLabel('Metric').selectOption({ label: 'Hours' });
  await editor.getByTitle('Line chart').click();
  await expect(editor.getByRole('cell', { name: 'June' })).toBeVisible();
  await expect(editor.getByText('Hours by Month')).toBeVisible();
  await expect(editor.getByText('March', { exact: true })).toHaveCount(0);
});

test('data errors are recoverable without losing source', async ({ page }) => {
  const editor = await open(page, 'data');
  await editor.getByLabel('Data source').fill('{');
  await expect(editor.getByRole('alert')).toBeVisible();
  await editor.getByLabel('Data source').fill('{"score":24}');
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await persist(page);
  await expect(editor.locator('.uts-leaf')).toContainText('24');
});

for (const kind of ['whiteboard', 'design'] as const) {
  test(kind + ' supports adding and labeling a layer', async ({ page }) => {
    const editor = await open(page, kind);
    await editor
      .locator('g[data-layer]')
      .first()
      .click({ position: { x: 30, y: 30 } });
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await editor.getByTitle('Add Note').click();
    await editor.getByLabel('Label').fill('Ready for review');
    await persist(page);
    await expect(editor.locator('svg text').filter({ hasText: 'Ready for review' })).toBeVisible();
    const download = page.waitForEvent('download');
    await editor.getByText('SVG', { exact: true }).click();
    expect((await download).suggestedFilename()).toBe('artboard.svg');
    const png = page.waitForEvent('download');
    await editor.getByText('PNG', { exact: true }).click();
    expect((await png).suggestedFilename()).toBe('artboard.png');
  });
}

test('the design system persists token changes', async ({ page }) => {
  const editor = await open(page, 'design-system');
  await editor.getByLabel('Font family').selectOption('monospace');
  await persist(page);
  await expect(editor.getByLabel('Font family')).toHaveValue('monospace');
});
