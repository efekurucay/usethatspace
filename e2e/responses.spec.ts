import { test, expect, type Page } from '@playwright/test';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
async function signIn(page: Page) {
  expect(
    (await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN } })).ok(),
  ).toBeTruthy();
  await page.goto('/');
}
async function create(page: Page, name: string) {
  await signIn(page);
  await button(page, 'New artifact').click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await button(page, 'Create artifact').click();
  await expect(page.locator('.uts-ballot')).toBeVisible();
}
async function share(page: Page) {
  await button(page, 'Share').click();
  await button(page, 'Create link').click();
  await expect(button(page, 'Start collecting')).toBeVisible();
  return page.getByLabel('Share URL').inputValue();
}
test('a poll stays read only until enabled and each browser edits only its own vote', async ({
  page,
  browser,
}) => {
  await create(page, 'Poll');
  await page.getByRole('textbox', { name: 'Question', exact: true }).fill('What should we improve?');
  await page.getByLabel('Option 1', { exact: true }).fill('Offline mode');
  await button(page, 'Save').click();
  await expect(page.getByText('Saved · r2')).toBeVisible();
  const link = await share(page);
  const first = await browser.newPage();
  const second = await browser.newPage({ viewport: { width: 375, height: 750 } });
  await first.goto(link);
  await expect(first.getByText('What should we improve?')).toBeVisible();
  await expect(first.getByRole('radio')).toHaveCount(0);
  await button(page, 'Start collecting').click();
  await expect(button(page, 'Close responses')).toBeVisible();
  await first.reload();
  await first.getByRole('radio', { name: 'Offline mode' }).check();
  await button(first, 'Submit response').click();
  await expect(first.getByText('Response saved')).toBeVisible();
  await second.goto(link);
  await expect(second.getByRole('radio', { name: 'Offline mode' })).not.toBeChecked();
  await expect(second.locator('.uts-ballot-meta')).not.toContainText('1 response');
  await second.getByRole('radio', { name: 'Usability' }).check();
  await button(second, 'Submit response').click();
  await expect(second.getByText('Response saved')).toBeVisible();
  await first.reload();
  await expect(first.getByRole('radio', { name: 'Offline mode' })).toBeChecked();
  await first.getByRole('radio', { name: 'Usability' }).check();
  await button(first, 'Update response').click();
  await expect(first.getByText('Response saved')).toBeVisible();
  const visibility = page.getByLabel('Show totals to participants');
  await visibility.check();
  await button(page, 'Save visibility').click();
  await expect(page.getByRole('dialog').getByText('2 · 100%')).toBeVisible();
  await button(second, 'Refresh').click();
  await expect(second.getByText('2 · 100%')).toBeVisible();
  expect(await second.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375);
  await visibility.uncheck();
  await button(page, 'Close responses').click();
  await expect(button(page, 'Reopen responses')).toBeVisible();
  await second.getByRole('radio', { name: 'Offline mode' }).check();
  await button(second, 'Update response').click();
  await expect(second.getByRole('alert')).toBeVisible();
  await second.reload();
  await expect(second.getByText('Responses are closed.')).toBeVisible();
  await expect(second.getByText('2 · 100%')).toHaveCount(0);
  await expect(second.getByRole('radio')).toHaveCount(0);
  await button(page, 'Revoke').click();
  await expect(page.getByText(/deletes all its responses/)).toBeVisible();
  await button(page, 'Confirm revoke').click();
  await expect(button(page, 'Revoke')).toHaveCount(0);
  await first.reload();
  await expect(first.getByText('Link unavailable')).toBeVisible();
  await first.close();
  await second.close();
});

test('meeting computes contiguous windows for two anonymous visitors in different time zones', async ({
  page,
  browser,
}) => {
  await create(page, 'Availability');
  const link = await share(page);
  await page.getByLabel('Show totals to participants').check();
  await button(page, 'Start collecting').click();
  await expect(button(page, 'Close responses')).toBeVisible();
  for (const zone of ['UTC', 'Asia/Tokyo']) {
    const reader = await browser.newPage({ timezoneId: zone, viewport: { width: 375, height: 750 } });
    await reader.goto(link);
    const grid = reader.getByRole('table');
    await expect(grid).toBeVisible();
    for (const row of [1, 2, 3])
      await grid
        .locator('tbody tr:nth-child(' + row + ') button')
        .first()
        .click();
    await button(reader, 'Submit response').click();
    await expect(reader.getByText('Response saved')).toBeVisible();
    await expect(reader.locator('.uts-best')).toContainText('available');
    expect(await reader.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375);
    await reader.close();
  }
  await page.getByRole('dialog').getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByRole('dialog').locator('.uts-best')).toContainText('Best time · 2 of 2 available');
});

test('HTML uses a separate form and keeps older responses visible after removing the form', async ({
  page,
  browser,
}) => {
  await signIn(page);
  const files = {
    'index.html':
      '<input aria-label="Try it"><output></output><script>document.querySelector("output").textContent=String(window.space.canUseServices)</script>',
    'responses.json': JSON.stringify({
      type: 'poll',
      question: 'Helpful?',
      options: ['Search', 'Docs'],
      multiple: true,
    }),
  };
  const { id } = await (
    await page.request.post('/api/artifacts', {
      data: {
        kind: 'html',
        entry: 'index.html',
        title: 'Vote',
        files,
        space: 'Tests',
        summary: '',
        sources: [],
      },
    })
  ).json();
  await page.goto('/a/' + id);
  await expect(page.frameLocator('iframe').locator('output')).toBeVisible();
  const link = await share(page);
  await button(page, 'Start collecting').click();
  await expect(button(page, 'Close responses')).toBeVisible();
  const reader = await browser.newPage();
  await reader.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw Error('No storage');
      },
    }),
  );
  await reader.goto(link);
  const frame = reader.frameLocator('iframe');
  await expect(frame.locator('output')).toHaveText('false');
  await frame.getByLabel('Try it').fill('Keep me');
  await button(reader, 'Respond').click();
  await reader.getByRole('checkbox', { name: 'Search' }).check();
  await button(reader, 'View app').click();
  await expect(frame.getByLabel('Try it')).toHaveValue('Keep me');
  await button(reader, 'Respond').click();
  await expect(reader.getByRole('checkbox', { name: 'Search' })).toBeChecked();
  await reader.getByRole('checkbox', { name: 'Docs' }).check();
  await button(reader, 'Submit response').click();
  await expect(reader.getByText('Response saved')).toBeVisible();
  await reader.close();
  await page.request.patch('/api/artifacts/' + id, {
    data: { baseRev: 1, files: { 'responses.json': null } },
  });
  await page.reload();
  await button(page, 'Share').click();
  await button(page, 'Responses').click();
  await expect(button(page, 'Close responses')).toBeVisible();
  await button(page, 'Update to r2').click();
  await button(page, 'Confirm update').click();
  await expect(page.getByText(/Revision 2 · /)).toBeVisible();
  await button(page, 'Responses').click();
  await page.getByRole('combobox', { name: 'Response history' }).selectOption('1');
  await expect(page.getByText('1 response · Closed')).toBeVisible();
  await expect(page.getByText('1 · 100%')).toHaveCount(2);
});
