import { test, expect } from '@playwright/test';
import { templates } from '../web/editors/templates.js';

test('the owner can add and remove protection without creating a new link or exposing a private edit', async ({
  page,
  browser,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN } });
  const artifact = await page.request.post('/api/artifacts', {
    data: { ...templates.docs, kind: 'docs', title: 'In review', space: 'Test', summary: '', sources: [] },
  });
  const { id } = await artifact.json();
  await page.goto('/a/' + id);
  await button('Share').click();
  await button('Create link').click();
  const url = await page.getByLabel('Share URL').inputValue();
  await page.request.patch('/api/artifacts/' + id, { data: { baseRev: 1, title: 'New draft' } });
  await button('Edit access').click();
  await page.getByLabel('Password (optional)').fill('Synthetic password');
  await page.getByLabel('Expires (optional, local time)').fill('2099-12-01T12:30');
  await button('Review access').click();
  await button('Confirm access').click();
  await expect(button('Edit access')).toBeEnabled();
  await expect(page.getByLabel('Share URL')).toHaveValue(url);
  const reader = await browser.newPage();
  await reader.goto(url);
  await reader.getByLabel('Password').fill('Synthetic password');
  await reader.getByRole('button', { name: 'View artifact' }).click();
  await expect(reader.getByText('In review', { exact: true })).toBeVisible();
  await button('Edit access').click();
  await page.getByLabel('Remove password').check();
  await page.getByLabel('Expires (optional, local time)').fill('');
  await button('Review access').click();
  await button('Confirm access').click();
  await expect(button('Edit access')).toBeEnabled();
  await expect(page.getByLabel('Share URL')).toHaveValue(url);
  await reader.reload();
  await expect(reader.getByText('In review', { exact: true })).toBeVisible();
  await button('Revoke').click();
  await button('Confirm revoke').click();
  await expect(button('Revoke')).toHaveCount(0);
  await reader.reload();
  await expect(reader.getByRole('heading', { name: 'Link unavailable' })).toBeVisible();
  await reader.close();
});

test('the public card renders before scripts, while the token opens only the matching artifact', async ({
  page,
  browser,
}) => {
  await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN } });
  const { id } = await (
    await page.request.post('/api/artifacts', {
      data: {
        title: 'Internal title',
        kind: 'html',
        space: 'Test',
        summary: 'Private draft',
        sources: [],
        entry: 'index.html',
        files: {
          'index.html':
            '<style>body{background:#fa1200}</style><h1>Sample</h1><script>if(window.space.canUseServices)document.body.style.background="blue"</script>',
        },
      },
    })
  ).json();
  await page.goto('/a/' + id);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Share').click();
  await page.getByLabel('Customize link preview').check();
  await expect(page.getByLabel('Preview description')).toHaveValue('Private draft');
  await page.getByLabel('Preview title').fill('Sun & sea <"review">');
  await page.getByLabel('Preview description').fill('Saturday');
  const cover = page.getByAltText('Link cover');
  await expect(cover).toBeVisible({ timeout: 10000 });
  const pixel = await cover.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return [img.naturalWidth, img.naturalHeight, ...ctx.getImageData(190, 100, 1, 1).data];
  });
  expect(pixel.slice(0, 2)).toEqual([1200, 630]);
  expect(pixel[2]).toBeGreaterThan(225);
  expect(pixel[4]).toBeLessThan(25);
  const jpeg = await cover.getAttribute('src');
  await button('Create link').click();
  const link = new URL(await page.getByLabel('Share URL').inputValue());
  expect(link.pathname).toMatch(/^\/s\/[\da-f-]{36}$/);
  const bot = await browser.newPage({ javaScriptEnabled: false });
  await bot.goto(link.pathname);
  await expect(bot.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Sun & sea <"review">');
  await expect(bot.locator('meta[property="og:description"]')).toHaveAttribute('content', 'Saturday');
  const html = await bot.content();
  expect(html).not.toContain('Private draft');
  expect(html).not.toContain('Internal title');
  expect(html).not.toContain(link.hash.slice(1));
  expect(
    (await bot.request.post('/api/view', { data: { token: link.hash.slice(1), shareId: id } })).status(),
  ).toBe(404);
  const image = await bot.locator('meta[property="og:image"]').getAttribute('content');
  expect(image).toBe(link.origin + link.pathname + '/cover.jpg');
  const res = await bot.request.get(image!);
  expect(res.headers()['content-type']).toBe('image/jpeg');
  expect('data:image/jpeg;base64,' + (await res.body()).toString('base64')).toBe(jpeg);
  const reader = await browser.newPage();
  await reader.goto(link.href);
  await expect(reader.frameLocator('iframe').getByRole('heading')).toHaveText('Sample');
  await button('Edit access').click();
  await page.getByLabel('Password (optional)').fill('Synthetic sample password');
  await button('Review access').click();
  await button('Confirm access').click();
  await expect(button('Edit access')).toBeEnabled();
  await bot.reload();
  await expect(bot.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Use That Space');
  expect((await bot.request.get(image!)).status()).toBe(404);
  await reader.close();
  await bot.close();
});
