import { test, expect, type Page } from '@playwright/test';
import { templates } from '../web/editors/templates.js';
import { kinds } from '../src/model.js';

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByLabel('Owner token').fill(process.env.UTS_TEST_TOKEN!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('create, edit, ask, restore and release a document, then revoke it', async ({ page, browser }) => {
  await signIn(page);
  await page.getByRole('button', { name: /New artifact/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Document/ })
    .click();
  await page.getByLabel('Title', { exact: true }).fill('Launch brief');
  await button(page, 'Create artifact').click();
  await button(page, 'Source').click();
  await page.getByLabel('File content').fill('# Launch review');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved · r2')).toBeVisible();
  await button(page, 'Editor').click();
  await expect(page.getByRole('heading', { name: 'Launch review' })).toBeVisible();
  await button(page, 'Comments').click();
  await button(page, 'Ask an agent').click();
  await page.getByLabel('Agent name').fill('researcher');
  await page.getByLabel('Comment text').fill('Where is the evidence?');
  await button(page, 'Send question').click();
  await expect(page.getByText('Where is the evidence?')).toBeVisible();
  await button(page, 'Close panel').click();
  await button(page, 'Share').click();
  await button(page, 'Create link').click();
  const url = await page.getByLabel('Share URL').inputValue();
  const visitor = await browser.newPage();
  await visitor.goto(url);
  await expect(visitor.getByRole('heading', { name: 'Launch review' })).toBeVisible();
  await expect(button(visitor, 'Save')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await button(page, 'History').click();
  await page.getByRole('button', { name: /Revision 1/ }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Restore revision').click();
  await expect(page.getByText('Saved · r3')).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByRole('heading', { name: 'Launch review' })).toBeVisible();
  await button(page, 'Share').click();
  await button(page, 'Revoke').click();
  await button(page, 'Confirm revoke').click();
  await expect(button(page, 'Confirm revoke')).toHaveCount(0);
  await visitor.reload();
  await expect(visitor.getByText('Link unavailable')).toBeVisible();
  await visitor.close();
});

test('sandbox renders bundled JS, CSS and data without a privileged parent bridge', async ({ page }) => {
  await signIn(page);
  const response = await page.request.post('/api/artifacts', {
    data: {
      ...templates.html,
      kind: 'html',
      space: 'Labs',
      summary: '',
      sources: [],
      files: {
        'index.html': '<link rel="stylesheet" href="color.css"><h1>Wait</h1><script src="app.js"></script>',
        'color.css': 'h1{color:#123456}',
        'app.js':
          "fetch('./data.json').then(r=>r.json()).then(d=>document.querySelector('h1').textContent=d.title)",
        'data.json': '{"title":"Ready"}',
      },
    },
  });
  const { id } = await response.json();
  await page.goto('/a/' + id);
  const heading = page.frameLocator('iframe').getByRole('heading');
  await expect(heading).toHaveText('Ready');
  await expect(heading).toHaveCSS('color', 'rgb(18, 52, 86)');
  await expect(page.locator('iframe')).toHaveAttribute('sandbox', 'allow-scripts');
  expect(await heading.evaluate(() => self.origin)).toBe('null');
  await button(page, 'Source').click();
  await page.getByLabel('File content').fill('<h1>After edit</h1>');
  await button(page, 'Preview').click();
  await expect(heading).toHaveText('After edit');
});

test.describe('Mobile library', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, isMobile: true });
  test('each template renders for owners and readers on a phone', async ({ page }) => {
    await signIn(page);
    for (const kind of kinds) {
      const response = await page.request.post('/api/artifacts', {
        data: { ...templates[kind], kind, space: 'Samples', summary: '', sources: [] },
      });
      const { id } = await response.json();
      const share = await page.request.post('/api/artifacts/' + id + '/shares', { data: { rev: 1 } });
      const { token } = await share.json();
      for (const target of ['/a/' + id, '/s#' + token]) {
        await page.goto(target);
        await expect(page.locator('.canvas')).toBeVisible();
        if (kind === 'html') {
          const frame = page.frameLocator('iframe');
          await page.evaluate(() => document.fonts.ready);
          const prompt = frame.getByRole('button', { name: /Next prompt/ });
          await expect(prompt).toBeInViewport();
          await prompt.tap();
          await expect(frame.locator('#note')).toHaveText('What do you want to explore?');
        } else {
          await expect(page.locator('.uts-editor')).toBeVisible();
          if (kind === 'whiteboard')
            await expect(page.locator('.uts-board canvas.interactive')).toBeVisible();
          await expect(page.locator('.uts-invalid')).toHaveCount(0);
        }
        await expect(page.getByRole('alert')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), kind).toBeLessThanOrEqual(
          390,
        );
      }
    }
  });
});

test('source uploads preserve UTF-8 signatures and reject undecodable text', async ({ page }) => {
  await signIn(page);
  const response = await page.request.post('/api/artifacts', {
    data: { ...templates.docs, kind: 'docs', space: 'Tests', summary: '', sources: [] },
  });
  const { id } = await response.json();
  await page.goto('/a/' + id);
  await button(page, 'Source').click();
  const upload = page.locator('input[type="file"]');
  await upload.setInputFiles({ name: 'invalid.csv', mimeType: 'text/csv', buffer: Buffer.from([0xfe]) });
  await expect(page.getByText(/must be UTF-8 text/)).toBeVisible();
  const content = '\ufeffİstanbul,Çanakkale';
  await upload.setInputFiles({ name: 'cities.csv', mimeType: 'text/csv', buffer: Buffer.from(content) });
  await page.getByTitle('cities.csv').first().click();
  await expect(page.getByLabel('File content')).toHaveValue(content);
  await button(page, 'Save').click();
  await expect(page.getByText('Saved · r2')).toBeVisible();
  const saved = await (await page.request.get('/api/artifacts/' + id)).json();
  expect(saved.files['cities.csv']).toBe(content);
  expect(saved.files['invalid.csv']).toBeUndefined();
});

test('a question stays on its selected source lines after another edit', async ({ page }) => {
  await signIn(page);
  const res = await page.request.post('/api/artifacts', {
    data: {
      ...templates.docs,
      kind: 'docs',
      space: 'Notes',
      summary: '',
      sources: [],
      entry: 'test.md',
      files: { 'test.md': 'one\r\ntwo\r\nthree\r\nfour' },
    },
  });
  const { id } = await res.json();
  await page.goto('/a/' + id);
  await button(page, 'Source').click();
  const field = page.getByLabel('File content');
  await field.press('Control+Home');
  await field.press('ArrowDown');
  await field.press('Shift+ArrowDown');
  await field.press('Shift+ArrowDown');
  await expect(button(page, 'Comment on selection')).toBeVisible();
  await button(page, 'Comment on selection').click();
  await expect(page.getByLabel('Comment location')).toHaveValue('test.md#L2-L3');
  const changed = await page.request.patch('/api/artifacts/' + id, {
    data: { baseRev: 1, files: { 'test.md': 'Updated' } },
  });
  expect(changed.ok()).toBe(true);
  await button(page, 'Ask an agent').click();
  await page.getByLabel('Agent name').fill('default');
  await page.getByLabel('Comment text').fill('Please verify the selection.');
  await button(page, 'Send question').click();
  await expect(page.getByText('Please verify the selection.')).toBeVisible();
  await expect(page.getByLabel('Comment location')).toHaveValue('');
  const notes = await (await page.request.get('/api/artifacts/' + id + '/comments')).json();
  expect(notes[0]).toMatchObject({ anchor: 'test.md#L2-L3', rev: 1, agent: 'default' });
});
