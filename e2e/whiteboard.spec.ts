import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { templates } from '../web/editors/templates.js';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const canvas = (page: Page) => page.locator('.uts-board canvas.interactive');

async function openBoard(page: Page, template = templates.whiteboard) {
  const login = await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN } });
  expect(login.ok()).toBeTruthy();
  const created = await page.request.post('/api/artifacts', {
    data: {
      ...template,
      kind: 'whiteboard',
      space: 'Boards',
      summary: 'Private',
      sources: [],
    },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto('/a/' + id);
  return '/api/artifacts/' + id;
}

async function download(page: Page, name: string, extension: string) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, name).click()]);
  expect(file.suggestedFilename()).toBe('board.' + extension);
  return readFileSync(await file.path());
}

async function draw(page: Page) {
  await expect(canvas(page)).toBeVisible();
  await page.getByTestId('toolbar-rectangle').click({ force: true });
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 260, box.y + 111);
  await page.mouse.down();
  await page.mouse.move(box.x + 405, box.y + 178, { steps: 10 });
  await page.mouse.up();
  await expect(button(page, 'Save')).toBeEnabled();
}

test('Excalidraw edits save native JSON, use local fonts and stay read-only on a shared link', async ({
  page,
  browser,
}) => {
  const outside: string[] = [];
  const fonts: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && url.hostname !== '127.0.0.1') outside.push(url.hostname);
    if (url.pathname.includes('Excalifont')) fonts.push(url.pathname);
  });
  const route = await openBoard(page);
  await expect(canvas(page)).toBeVisible();
  await button(page, 'Fit to content').click();
  await expect(button(page, 'Save')).toBeDisabled();
  await expect.poll(() => fonts.length).toBeGreaterThan(0);
  await draw(page);
  await button(page, 'Save').click();
  await expect(page.getByText('Saved · r2')).toBeVisible();
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  await expect(button(page, 'Save')).toBeDisabled();
  const saved = await (await page.request.get(route)).json();
  const scene = JSON.parse(saved.files[saved.entry]);
  expect(scene.source).toBe('Use That Space');
  expect(scene.elements).toHaveLength(
    JSON.parse(templates.whiteboard.files[templates.whiteboard.entry]).elements.length + 1,
  );
  const file = JSON.parse((await download(page, 'Excalidraw', 'excalidraw')).toString());
  expect(file.elements.map((el: { id: string }) => el.id)).toEqual(
    scene.elements.map((el: { id: string }) => el.id),
  );
  expect((await download(page, 'SVG', 'svg')).toString()).toContain('<svg');
  expect((await download(page, 'PNG', 'png')).subarray(1, 4).toString()).toBe('PNG');
  expect(outside).toEqual([]);
  const { token } = await (await page.request.post(route + '/shares', { data: { rev: 2 } })).json();
  const reader = await browser.newPage();
  await reader.goto('/s#' + token);
  await expect(canvas(reader)).toBeVisible();
  await expect(reader.getByTestId('toolbar-rectangle')).toHaveCount(0);
  await expect(button(reader, 'Add image')).toHaveCount(0);
  await expect(button(reader, 'Save')).toHaveCount(0);
  await reader.close();
});

test('importing a drawing validates before creation and preserves the exported scene', async ({ page }) => {
  await openBoard(page);
  await expect(canvas(page)).toBeVisible();
  const buffer = await download(page, 'Excalidraw', 'excalidraw');
  await button(page, 'Back to library').click();
  await button(page, 'New artifact').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Whiteboard' }).click();
  const file = dialog.getByLabel('Excalidraw file');
  const props = { name: 'project.excalidraw', mimeType: 'application/json' };
  await file.setInputFiles({ ...props, buffer: Buffer.from('{}') });
  await button(page, 'Create artifact').click();
  await expect(dialog).toContainText('Check type');
  await file.setInputFiles({ ...props, buffer });
  await button(page, 'Create artifact').click();
  await expect(canvas(page)).toBeVisible();
  await expect(button(page, 'Save')).toBeDisabled();
  const scene = await (
    await page.request.get('/api/artifacts/' + new URL(page.url()).pathname.split('/').pop())
  ).json();
  expect(scene.files['board.excalidraw']).toBe(buffer.toString());
});

test('compact agent shapes open without writes and convert on edit, retaining files and immutable history', async ({
  page,
}) => {
  const input = JSON.stringify([
    { type: 'note', x: 22, y: 100, width: 220, height: 150, color: '#ffdd88', text: 'Plan' },
    { type: 'arrow', x: 300, y: 120, width: -40, height: 0, color: '#336688' },
    {
      type: 'pen',
      x: 12,
      y: 8,
      width: 23,
      height: 21,
      color: '#456789',
      points: [
        [0, 0],
        [6, 15],
        [23, 21],
      ],
    },
  ]);
  const files = { 'board.json': input, 'notes.md': 'Source notes' };
  const route = await openBoard(page, { title: 'Agent board', entry: 'board.json', files });
  await expect(canvas(page)).toBeVisible();
  await expect(button(page, 'Save')).toBeDisabled();
  const exported = JSON.parse((await download(page, 'Excalidraw', 'excalidraw')).toString());
  expect(exported.elements).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ type: 'text', text: 'Plan' }),
      expect.objectContaining({
        type: 'arrow',
        points: [
          [0, 0],
          [-40, 0],
        ],
      }),
      expect.objectContaining({
        type: 'freedraw',
        points: [
          [0, 0],
          [6, 15],
          [23, 21],
        ],
      }),
    ]),
  );
  await expect(button(page, 'Save')).toBeDisabled();
  await draw(page);
  await button(page, 'Save').click();
  await expect(page.getByText('Saved · r2')).toBeVisible();
  const next = await (await page.request.get(route)).json();
  expect(next.files['notes.md']).toBe('Source notes');
  expect(JSON.parse(next.files['board.json']).type).toBe('excalidraw');
  expect((await (await page.request.get(route + '?rev=1')).json()).files).toEqual(files);
});

test('source accepts Excalidraw files, rejects embedded sites and allows recovery', async ({ page }) => {
  const bad = {
    type: 'excalidraw',
    version: 2,
    elements: [
      { id: 'embed', type: 'embeddable', x: 0, y: 0, width: 100, height: 100, link: 'https://example.org' },
    ],
  };
  await openBoard(page, {
    title: 'Import',
    entry: 'invalid.json',
    files: { 'invalid.json': JSON.stringify(bad) },
  });
  await expect(page.locator('.uts-invalid')).toContainText('Check');
  await button(page, 'Source').click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'example.excalidraw',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(templates.whiteboard.files[templates.whiteboard.entry]),
  });
  await expect(page.getByLabel('File content')).toHaveValue(/"excalidraw"/);
  await button(page, 'Set as entry').click();
  await button(page, 'Editor').click();
  await expect(canvas(page)).toBeVisible();
  await page.getByLabel('Whiteboard image').setInputFiles({
    name: 'dot.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await expect
    .poll(
      async () =>
        JSON.parse((await download(page, 'Excalidraw', 'excalidraw')).toString()).elements.at(-1).type,
    )
    .toBe('image');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved · r2')).toBeVisible();
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  const file = JSON.parse((await download(page, 'Excalidraw', 'excalidraw')).toString());
  expect(Object.keys(file.files)).toHaveLength(1);
});
