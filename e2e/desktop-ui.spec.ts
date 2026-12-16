import { test, expect, type Page } from '@playwright/test';
import type { Publication } from '../src/model.js';
import { templates } from '../web/editors/templates.js';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const site = 'https://space.example.org';

async function captureClipboard(page: Page) {
  await page.addInitScript(() => {
    let clipboard = '';
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          clipboard = text;
        },
        readText: async () => clipboard,
      },
    });
  });
  return () => page.evaluate(() => navigator.clipboard.readText());
}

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
  await expect(page.getByLabel('Server URL')).toBeHidden();
  await page.getByText('I have a server URL', { exact: true }).click();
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
  await expect(button(page, 'Copy setup prompt')).toBeVisible();
  await button(page, 'Close').click();
  await button(page, 'Open by ID').click();
  await page.getByLabel('Artifact ID or local link').fill('usethatspace://local/a/' + id);
  await button(page, 'Open artifact').click();
  await expect(page.getByLabel('Artifact title')).toHaveValue('Desktop example');
});

test('Mac owner can remember and forget a saved sign-in or open the server directly', async ({ page }) => {
  const { settings, opened } = await desktop(page, true);
  settings.servers.push(site);
  Object.assign(settings, { remembered: [] });
  const token = 'synthetic-token'.repeat(3);
  await page.route('**/api/desktop/sign-in', (route) => {
    const save = route.request().method() === 'POST';
    expect(route.request().postDataJSON()).toEqual(save ? { origin: site, token } : { origin: site });
    Object.assign(settings, { remembered: save ? [site] : [] });
    return route.fulfill({ json: settings });
  });
  await page.goto('/');
  await page.locator('.server-shortcut').click();
  await expect.poll(() => opened.length).toBe(1);
  await button(page, 'Workspaces').click();
  await button(page, 'Remember sign-in…').click();
  await page.getByLabel('Owner token').fill(token);
  await button(page, 'Sign in and remember').click();
  await expect.poll(() => opened.length).toBe(2);
  await button(page, 'Workspaces').click();
  await button(page, 'Sign-in saved · Forget token').click();
  await expect(button(page, 'Remember sign-in…')).toBeVisible();
  expect(await page.locator('body').textContent()).not.toContain(token);
});

test('self-hosting guidance copies a private setup plan without connecting or uploading', async ({
  page,
}) => {
  const { settings, opened } = await desktop(page);
  const clipboard = await captureClipboard(page);
  await page.goto('/');
  await button(page, 'Connect to a server').click();
  await button(page, 'Copy setup prompt').click();
  await expect(button(page, 'Prompt copied')).toBeVisible();
  const prompt = await clipboard();
  for (const term of [
    'github.com/efekurucay/usethatspace',
    'Docker',
    'Cloudflare Workers',
    'approval',
    'Never upload',
    '/healthz',
    'bare server URL',
  ])
    expect(prompt).toContain(term);
  expect(prompt).not.toMatch(/space-test|Desktop example|notes\.csv|127\.0\.0\.1/);
  await page.getByText('Preview prompt', { exact: true }).click();
  await expect(page.locator('.prompt-preview pre')).toHaveText(prompt);
  expect(opened).toEqual([]);
  expect(settings.servers).toEqual([]);
  expect(settings.started).toBe(false);
});

test('local prompt and manual configuration target the same installation with no extra environment', async ({
  page,
}) => {
  const { settings } = await desktop(page, true);
  const clipboard = await captureClipboard(page);
  const env = { ELECTRON_RUN_AS_NODE: '1', UTS_LOCAL_DIR: '/Local Space/Workspace' };
  Object.assign(settings.mcp, { env: { ...env, UNRELATED_TOKEN: 'private-test-key' } });
  await page.goto('/');
  await button(page, 'Connect an agent').click();
  await expect(page.locator('.mcp-config')).toBeHidden();
  await button(page, 'Copy setup prompt').click();
  const prompt = await clipboard();
  expect(prompt).toContain('MCP stdio');
  expect(prompt).toContain('artifact_guide');
  expect(prompt).not.toMatch(/private-test-key|UNRELATED_TOKEN|\/mcp\b|Desktop example/);
  await page.getByText('MCP configuration', { exact: true }).click();
  await button(page, 'Copy configuration').click();
  const raw = await clipboard();
  expect(prompt.endsWith(raw)).toBeTruthy();
  expect(JSON.parse(raw)).toEqual({ mcpServers: { space: { ...settings.mcp, env } } });
});

test('hosted setup shares only the MCP endpoint and offers separate manual controls', async ({
  page,
  baseURL,
}) => {
  const clipboard = await captureClipboard(page);
  await page.request.post('/api/login', { data: { token: process.env.UTS_TEST_TOKEN } });
  await page.goto('/?token=private-test-key#private-fragment');
  await button(page, 'Connect an agent').click();
  await button(page, 'Copy setup prompt').click();
  const prompt = await clipboard();
  for (const term of [baseURL + '/mcp', 'Streamable HTTP', 'secret store', 'artifact_guide', 'review access'])
    expect(prompt).toContain(term);
  expect(prompt).not.toContain(process.env.UTS_TEST_TOKEN!);
  expect(prompt).not.toMatch(/private-test-key|private-fragment|UTS_LOCAL_DIR|mcpServers/);
  await page.getByText('MCP connection details', { exact: true }).click();
  await button(page, 'Copy URL').click();
  expect(await clipboard()).toBe(baseURL + '/mcp');
  await page.getByText('Try a first prompt', { exact: true }).click();
  await button(page, 'Copy prompt').click();
  expect(await clipboard()).toContain('Markdown project brief');
});

test('setup still offers selectable prompt text when clipboard access is blocked', async ({ page }) => {
  await desktop(page, true);
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await page.goto('/');
  await button(page, 'Connect an agent').click();
  await button(page, 'Copy setup prompt').click();
  const manual = page.getByRole('dialog', { name: 'Copy manually' }).locator('textarea');
  await expect(manual).toHaveValue(/space-test/);
  expect(
    await manual.evaluate(
      (el) =>
        el instanceof HTMLTextAreaElement &&
        el.readOnly &&
        el.selectionStart === 0 &&
        el.selectionEnd === el.value.length,
    ),
  ).toBeTruthy();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Copy setup prompt')).toBeVisible();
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
  await expect(page.locator('.studio-header .published-badge')).toHaveText('Published r1');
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
  await expect(page.locator('.published-badge')).toHaveCount(0);
  expect(calls.at(-1)).toEqual({
    action: 'revoke',
    id,
    origin: site,
    expected: 2,
    expectedShareId: 'shared',
    expectedTag: 'revision-2',
  });
});

test('desktop previews a custom upload locally and only sends the approved card on confirmation', async ({
  page,
}) => {
  const { settings, id } = await desktop(page);
  settings.servers.push(site);
  const calls: Record<string, unknown>[] = [];
  await page.route('**/api/desktop/publication', (route) => {
    calls.push(route.request().postDataJSON());
    return route.fulfill({ json: { publication: null } });
  });
  await page.goto('/a/' + id);
  await button(page, 'Publish').click();
  await button(page, 'Check server').click();
  await page.getByLabel('Customize link preview').check();
  const cover = page.getByRole('img', { name: 'Link cover' });
  await expect(cover).toBeVisible();
  const initial = await cover.getAttribute('src');
  await page.getByLabel('Preview description').fill('Public summary');
  await page.getByLabel('Upload cover').setInputFiles('docs/assets/social.jpg');
  await expect(cover).toBeVisible();
  await expect(cover).not.toHaveAttribute('src', initial!);
  const upload = await cover.getAttribute('src');
  await button(page, 'Publish revision').click();
  await expect(cover).toBeVisible();
  expect(calls).toHaveLength(1);
  await button(page, 'Confirm publish').click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1].preview).toEqual({
    title: 'Desktop example',
    description: 'Public summary',
    image: upload!.split(',')[1],
  });
});
