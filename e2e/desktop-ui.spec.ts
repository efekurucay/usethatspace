import { test, expect, type Page } from '@playwright/test';
import type { Publication } from '../src/model.js';
import { templates } from '../web/editors/templates.js';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const site = 'https://space.example.org';

async function desktop(page: Page, started = false) {
  const settings = { started, servers: [] as string[], mcp: { command: 'space-test', args: ['--stdio'] } };
  const opened: string[] = [];
  await page.route('**/api/session', (route) =>
    route.fulfill({ json: { authenticated: true, desktop: true } }),
  );
  await page.route('**/api/desktop', (route) => route.fulfill({ json: settings }));
  await page.route('**/api/desktop/start', (route) => {
    settings.started = true;
    return route.fulfill({ json: settings });
  });
  await page.route('**/api/desktop/servers', (route) => {
    const { origin } = route.request().postDataJSON();
    if (route.request().method() === 'POST') settings.servers.push(origin);
    else settings.servers = settings.servers.filter((item) => item !== origin);
    return route.fulfill({ json: settings });
  });
  await page.route('**/api/desktop/open', (route) => {
    opened.push(route.request().postDataJSON().origin);
    return route.fulfill({ json: { ok: true } });
  });
  const session = await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN } });
  expect(session.ok()).toBe(true);
  const created = await page.request.post('/api/artifacts', {
    data: {
      ...templates.docs,
      title: 'Desktop example',
      kind: 'docs',
      space: 'Tests',
      summary: 'Private',
      sources: [],
      entry: 'doc.md',
      files: { 'doc.md': '# Desktop example', 'notes.csv': 'A,B' },
    },
  });
  const { id } = await created.json();
  return { settings, opened, id };
}

test('desktop remembers the local choice, manages origins and opens a local ID', async ({ page }) => {
  const { settings, opened, id } = await desktop(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Where would you like to work?' })).toBeVisible();
  await button(page, 'Connect to a server').click();
  await page.getByLabel('Server URL').fill(site + '/unexpected');
  await button(page, 'Save and open').click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(opened).toEqual([]);
  await page.getByLabel('Server URL').fill(site + '/');
  await button(page, 'Save and open').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(opened).toEqual([site]);
  await button(page, 'On this device').click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  expect(settings.started).toBe(true);
  await page.reload();
  await expect(button(page, 'Workspaces')).toBeVisible();
  await expect(button(page, 'Sign out')).toHaveCount(0);
  await button(page, 'Workspaces').click();
  await button(page, 'Remove ' + site).click();
  await button(page, 'Confirm removal').click();
  await expect(button(page, 'Remove ' + site)).toHaveCount(0);
  await button(page, 'Close').click();
  await button(page, 'Connect an agent').click();
  await expect(page.getByRole('dialog')).toContainText('space-test');
  await button(page, 'Close').click();
  await button(page, 'Open by ID').click();
  await page.getByLabel('Artifact ID or local link').fill('usethatspace://local/a/' + id);
  await button(page, 'Open artifact').click();
  await expect(page.getByLabel('Artifact title')).toHaveValue('Desktop example');
});

test('desktop reviews saved files and asks before sending, updating or revoking a revision', async ({
  page,
}) => {
  const { settings, id } = await desktop(page);
  settings.servers.push(site, 'https://second.example.org');
  const calls: Record<string, unknown>[] = [];
  let publication: Publication | null = null;
  await page.route('**/api/desktop/publication', (route) => {
    const input = route.request().postDataJSON();
    calls.push(input);
    if (calls.length === 1) return route.fulfill({ status: 401, json: { error: 'Sign in' } });
    if (input.action === 'publish') {
      publication = {
        artifactId: 'remote',
        shareId: 'shared',
        rev: input.expected + 1,
        sourceRev: input.sourceRev,
        accessTag: 'revision-' + (input.expected + 1),
        protected: publication?.protected ?? !!input.password,
        expiresAt: publication?.expiresAt ?? input.expiresAt,
      };
      return route.fulfill({ json: { publication, url: input.expected ? undefined : site + '/s#sample' } });
    }
    if (input.action === 'protect' && publication) {
      publication = {
        ...publication,
        accessTag: 'policy',
        protected: !!input.password,
        expiresAt: input.expiresAt,
      };
    }
    if (input.action === 'revoke') publication = null;
    return route.fulfill({ json: { publication } });
  });
  await page.goto('/a/' + id);
  await expect(button(page, 'Publish')).toBeVisible();
  await expect(button(page, 'Share')).toHaveCount(0);
  await button(page, 'Publish').click();
  expect(calls).toHaveLength(0);
  await button(page, 'Check server').click();
  await expect(page.getByRole('alert')).toContainText('sign in');
  await button(page, 'Check server').click();
  await expect(page.getByLabel('Included files')).toContainText('notes.csv');
  await page.getByLabel('Password (optional)').fill('Discarded on server switch');
  await button(page, 'Publish revision').click();
  expect(calls).toHaveLength(2);
  await page.getByLabel('Destination').selectOption({ index: 1 });
  await expect(button(page, 'Confirm publish')).toHaveCount(0);
  await page.getByLabel('Destination').selectOption(site);
  await button(page, 'Check server').click();
  await expect(page.getByLabel('Password (optional)')).toHaveValue('');
  await page.getByLabel('Password (optional)').fill('Reader test password');
  await page.getByLabel('Expires (optional, local time)').fill('2020-01-01T00:00');
  await button(page, 'Publish revision').click();
  await expect(page.getByRole('alert')).toContainText('future');
  const expiresAt = await page.evaluate(() => new Date('2099-12-01T12:30').toISOString());
  await page.getByLabel('Expires (optional, local time)').fill('2099-12-01T12:30');
  await button(page, 'Publish revision').click();
  await expect(page.getByRole('dialog')).toContainText('Password required');
  await button(page, 'Confirm publish').click();
  await expect(page.getByLabel('Published URL')).toHaveValue(site + '/s#sample');
  expect(calls.at(-1)).toEqual({
    action: 'publish',
    id,
    origin: site,
    expected: 0,
    sourceRev: 1,
    expiresAt,
    password: 'Reader test password',
  });
  await button(page, 'Done').click();
  await page.getByLabel('Artifact title').fill('New title');
  await expect(button(page, 'Publish')).toBeDisabled();
  await button(page, 'Save').click();
  await button(page, 'Publish').click();
  await button(page, 'Check server').click();
  await button(page, 'Edit access').click();
  await page.getByLabel('Remove password').check();
  await page.getByLabel('Expires (optional, local time)').fill('');
  await button(page, 'Review access').click();
  await expect(page.getByRole('dialog')).toContainText('No password · No expiration');
  await button(page, 'Confirm access').click();
  await expect(page.getByRole('dialog')).toContainText('Updated access');
  expect(calls.at(-1)).toEqual({
    action: 'protect',
    id,
    origin: site,
    expected: 1,
    expectedShareId: 'shared',
    expectedTag: 'revision-1',
    password: null,
    expiresAt: null,
  });
  await button(page, 'Update link').click();
  await button(page, 'Confirm update').click();
  await expect(page.getByRole('dialog')).toContainText('Local r2');
  expect(calls.at(-1)).toEqual({
    action: 'publish',
    id,
    origin: site,
    expected: 1,
    expectedShareId: 'shared',
    expectedTag: 'policy',
    sourceRev: 2,
  });
  await button(page, 'Revoke link').click();
  await button(page, 'Confirm revoke').click();
  await expect(page.getByRole('dialog')).toContainText('Link revoked');
  expect(calls.at(-1)).toEqual({
    action: 'revoke',
    id,
    origin: site,
    expected: 2,
    expectedShareId: 'shared',
    expectedTag: 'revision-2',
  });
});
