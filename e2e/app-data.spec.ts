import { test, expect } from '@playwright/test';

test('private state requires owner consent, detects a stale write and stays unavailable in shared HTML', async ({
  page,
  browser,
}) => {
  await page.goto('/');
  await page.getByLabel('Owner token').fill(process.env.UTS_TEST_TOKEN!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  const response = await page.request.post('/api/artifacts', {
    data: {
      title: 'Private counter',
      kind: 'html',
      space: 'Tests',
      sources: [],
      summary: '',
      entry: 'index.html',
      files: {
        'index.html': `<button>Load</button><output></output><script>
   document.querySelector('button').onclick=async()=>{
    const output=document.querySelector('output');
    try {
      const {version}=await space.storage.read();
      await space.storage.write(7,version);
      await space.storage.write(8,version);
    }catch(e){output.textContent=String(e.status)}
   }
   </script>`,
      },
    },
  });
  const { id } = await response.json();
  const route = '/api/artifacts/' + id;
  const run = async () => page.frameLocator('iframe').getByRole('button', { name: 'Load' }).click();
  const result = page.frameLocator('iframe').locator('output');
  await page.goto('/a/' + id);
  await run();
  await page.getByRole('button', { name: 'Deny' }).click();
  await expect(result).toHaveText('403');
  await page.reload();
  await run();
  await page.getByRole('button', { name: 'Allow for this preview' }).click();
  await expect(result).toHaveText('409');
  expect(await (await page.request.get(route + '/state?rev=1')).json()).toEqual({ value: 7, version: 1 });
  const share = await (await page.request.post(route + '/shares', { data: { rev: 1 } })).json();
  const visitor = await browser.newPage();
  expect((await visitor.request.get(route + '/state?rev=1')).status()).toBe(401);
  expect(
    (await visitor.request.put(route + '/state', { data: { rev: 1, expected: 1, value: null } })).status(),
  ).toBe(401);
  await visitor.close();
  await page.goto('/s#' + share.token);
  await run();
  await expect(result).toHaveText('403');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
