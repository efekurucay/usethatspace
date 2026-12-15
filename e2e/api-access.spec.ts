import { expect, test, type Page } from '@playwright/test';

const endpoint = 'https://api.example.org/forecast?city=Izmir';
const html = `<!doctype html><button>Get forecast</button><output></output>
<script>
  async function load() {
    const result = document.querySelector('output');
    result.textContent = 'Waiting';
    try {
      const data = await window.space.request({ url: '${endpoint}' });
      result.textContent = data.city;
    } catch (error) {
      result.textContent = error.message;
    }
  }
  document.querySelector('button').onclick = load;
  load();
</script>`;

async function openPreview(page: Page) {
  const calls: string[] = [];
  await page
    .context()
    .addCookies([{ url: endpoint, name: 'api-session', value: 'test', sameSite: 'None', secure: true }]);
  await page.context().route('https://api.example.org/**', async (route) => {
    const req = route.request();
    calls.push(req.method() + ' ' + req.url());
    const headers = await req.allHeaders();
    expect(headers.authorization).toBeUndefined();
    expect(headers.cookie).toBeUndefined();
    expect(headers.referer).toBeUndefined();
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: { city: 'Izmir' } });
  });
  const login = await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN } });
  expect(login.ok()).toBe(true);
  const created = await page.request.post('/api/artifacts', {
    data: {
      title: 'Forecast',
      kind: 'html',
      entry: 'index.html',
      files: { 'index.html': html },
      space: 'Tests',
      summary: '',
      sources: [],
    },
  });
  const { id } = await created.json();
  await page.goto('/a/' + id);
  await page.evaluate(() => document.fonts.ready);
  const frame = page.frameLocator('iframe');
  const result = frame.locator('output');
  const load = frame.getByRole('button', { name: 'Get forecast' });
  const dialog = page.getByRole('dialog', { name: 'Allow an external request?' });
  await expect(result).toHaveText(/user action/);
  return { id, result, load, dialog, calls };
}

test('an external API call needs focused interaction and one-time owner approval', async ({ page }) => {
  const { result, load, dialog, calls } = await openPreview(page);
  expect(
    await load.evaluate(
      (_, endpoint) =>
        fetch(endpoint).then(
          () => true,
          () => false,
        ),
      endpoint,
    ),
  ).toBe(false);
  await load.click();
  await expect(dialog).toContainText('GET ' + endpoint);
  await expect(dialog.getByRole('button', { name: 'Deny' })).toBeFocused();
  expect(calls).toEqual([]);
  await dialog.getByRole('button', { name: 'Deny' }).click();
  await expect(result).toHaveText(/denied/);
  expect(calls).toEqual([]);
  await load.click();
  await dialog.getByRole('button', { name: 'Allow once' }).click();
  await expect(result).toHaveText('Izmir');
  await load.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(result).toHaveText(/denied/);
  expect(calls).toEqual(['GET ' + endpoint]);
});

test('external requests are unavailable in unsaved and shared previews', async ({ page }) => {
  const { id, result, load, dialog, calls } = await openPreview(page);
  const share = await page.request.post('/api/artifacts/' + id + '/shares', { data: { rev: 1 } });
  const { token } = await share.json();
  await page.getByLabel('Artifact title').fill('Local edit');
  await expect(result).toHaveText(/user action|saved owner preview/);
  await load.click();
  await expect(result).toContainText('saved owner preview');
  await expect(dialog).toHaveCount(0);
  const reader = await page.context().newPage();
  await reader.goto('/s#' + token);
  const frame = reader.frameLocator('iframe');
  await frame.getByRole('button', { name: 'Get forecast' }).click();
  await expect(frame.locator('output')).toContainText('saved owner preview');
  await expect(reader.getByRole('dialog')).toHaveCount(0);
  expect(calls).toEqual([]);
});

test('an approval for a stale revision cannot send a request', async ({ page }) => {
  const { id, load, dialog, calls, result } = await openPreview(page);
  await load.click();
  await expect(dialog).toBeVisible();
  await page.route('**/api/artifacts/' + id + '/head', (route) => route.fulfill({ json: { rev: 2 } }));
  await dialog.getByRole('button', { name: 'Allow once' }).click();
  await expect(result).toHaveText(/latest revision/);
  expect(calls).toEqual([]);
});
