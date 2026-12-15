import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { test as base, expect } from '@playwright/test';
import type { Artifact, Library } from '../src/model.js';

const origin = 'http://127.0.0.1:18789';

// Resolve compiled modules together so the server serves the production browser bundle.
const test = base.extend<{ workspace: { store: Library; item: Artifact } }>({
  workspace: async ({ page }, use) => {
    const { Store }: typeof import('../src/store.js') = await import(
      new URL('../dist/store.js', import.meta.url).href
    );
    const { application }: typeof import('../src/http.js') = await import(
      new URL('../dist/http.js', import.meta.url).href
    );
    const store = new Store(':memory:');
    const owner = randomBytes(32).toString('base64url');
    const server = application(store, { owner, origin, agents: {} });
    try {
      server.listen(18789, '127.0.0.1');
      await once(server, 'listening');
      const item = store.create(
        {
          kind: 'docs',
          title: 'Release notes',
          space: 'Product',
          entry: 'notes.md',
          files: { 'notes.md': '# Release notes' },
          summary: 'Synthetic handoff',
          sources: [],
        },
        'researcher',
      );
      await page.clock.install();
      await page.goto(origin + '/a/' + item.id);
      await page.getByLabel('Owner token').fill(owner);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await expect(page.getByRole('heading', { name: item.title })).toBeVisible();
      await use({ store, item });
    } finally {
      if (server.listening) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      store.close();
    }
  },
});

test('direct sign-in follows an agent update and preserves unsaved work on conflict', async ({
  page,
  workspace,
}) => {
  const { store, item } = workspace;
  const updated = store.update(item.id, item.rev, { title: 'Approved release' }, 'reviewer');
  await page.clock.fastForward(5100);
  await expect(page.getByLabel('Artifact title')).toHaveValue(updated.title);
  await page.getByRole('button', { name: 'Source' }).click();
  const editor = page.getByLabel('File content');
  await editor.fill('# Local draft');
  store.update(item.id, updated.rev, { files: { 'notes.md': '# Agent draft' } }, 'reviewer');
  await page.clock.fastForward(5100);
  await expect(page.getByRole('alert')).toContainText('Another edit');
  await expect(editor).toHaveValue('# Local draft');
  await page.getByRole('button', { name: 'Save a copy' }).click();
  await expect(page.getByRole('heading', { name: 'Local draft' })).toBeVisible();
  const copy = store.get(new URL(page.url()).pathname.split('/').pop()!);
  expect(copy.id).not.toBe(item.id);
  expect(copy.files['notes.md']).toBe('# Local draft');
  expect(store.get(item.id).files['notes.md']).toBe('# Agent draft');
});

test('a bundled file survives source upload, export and import as a separate artifact', async ({
  page,
  workspace,
}) => {
  const { store, item } = workspace;
  await page.getByRole('button', { name: 'Source' }).click();
  const style = 'body { color: blue; }';
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'style.css', mimeType: 'text/css', buffer: Buffer.from(style) });
  await expect(page.getByLabel('File content')).toHaveValue(style);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export ZIP' }).click();
  const archive = await downloading;
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.getByRole('button', { name: 'New artifact' }).click();
  await page.getByLabel('Import archive').setInputFiles(await archive.path());
  await expect(page.getByRole('heading', { name: item.title })).toBeVisible();
  const imported = store.get(new URL(page.url()).pathname.split('/').pop()!);
  expect(imported.id).not.toBe(item.id);
  expect(imported.rev).toBe(1);
  expect(imported.files).toEqual({ ...item.files, 'style.css': style });
});
