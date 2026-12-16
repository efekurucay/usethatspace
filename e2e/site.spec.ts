import { expect, test } from '@playwright/test';

const site = new URL('../docs/index.html', import.meta.url).href;

test.use({ reducedMotion: 'reduce' });

test('the demo works without a workspace or network and keeps changes in the tab', async ({ page }) => {
  const requests: string[] = [];
  await page.route(/^https?:/, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto(site);
  await page.getByRole('link', { name: 'Try the demo' }).click();
  const search = page.getByRole('searchbox');
  await search.fill('dashboard');
  const viewer = page.getByRole('dialog');
  await page.getByRole('button', { name: /Audience/ }).click();
  await viewer.getByRole('button', { name: 'Signups' }).click();
  await expect(viewer).toContainText('2,103');
  await viewer.getByLabel('Favorite').click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Favorites' }).click();
  await expect(page.getByRole('button', { name: /Audience/ })).toBeVisible();
  await page.getByRole('button', { name: /Pacific Light/ }).click();
  await viewer.getByRole('button', { name: 'Slide 2' }).click();
  await expect(viewer).toContainText('COLOR STUDY');
  await viewer.getByLabel('Close').click();
  await search.fill('nothing matches');
  await page.getByRole('button', { name: 'Show all artifacts' }).click();
  await page.getByRole('button', { name: /Weekend trip/ }).click();
  await viewer.getByRole('button', { name: 'Coast' }).click();
  await expect(viewer.getByRole('button', { name: 'Coast' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.getByRole('button', { name: 'Favorites' }).click();
  await expect(page.getByRole('button', { name: /Audience/ })).toHaveCount(0);
  expect(requests).toEqual([]);
});

test('mobile navigation reaches examples and platform downloads', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(site);
  await page.getByRole('button', { name: 'Toggle navigation' }).click();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('navigation').getByText('Demo')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('navigation')).toBeHidden();
  await page.getByLabel('Filter library').selectOption('Personal');
  await page.getByRole('button', { name: 'List view' }).click();
  await page.getByRole('button', { name: /Orbit generator/ }).click();
  await page.getByRole('slider').fill('18');
  await expect(page.getByRole('dialog').locator('ellipse')).toHaveCount(18);
  await page.getByLabel('Close', { exact: true }).click();
  await page.getByRole('link', { name: 'Download app' }).first().click();
  await expect(page.locator('#downloads')).toBeInViewport();
  await expect(page.locator('#downloads .links a')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});
