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
