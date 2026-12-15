import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test, expect, type Page } from '@playwright/test';

async function create(page: Page, entry: string, files: Record<string, string>) {
  await page.goto('/');
  await page.getByLabel('Owner token').fill(process.env.UTS_TEST_TOKEN!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  const response = await page.request.post('/api/artifacts', {
    data: { title: 'React demo', kind: 'html', entry, files, space: 'React', summary: '', sources: [] },
  });
  expect(response.ok()).toBeTruthy();
  const { id } = await response.json();
  await page.goto('/a/' + id);
  return id;
}

test('TSX runs only in a sandbox for owner and reader with local data, CSS and npm imports', async ({
  page,
  browser,
}) => {
  const cwd = test.info().outputPath('bundle');
  mkdirSync(cwd, { recursive: true });
  execFileSync(process.execPath, [resolve('scripts/vendor.mjs'), 'fflate', process.cwd()], { cwd });
  const files = {
    'src/App.tsx': `
import { useState } from 'react';
import { z } from 'zod';
import Papa from 'papaparse';
import { Button } from './Button';
import label from '../label.json';
import { strToU8, strFromU8 } from 'fflate';
import './app.css';
export default function App() {
  const [n, setN] = useState<number>(0);
  const text = z.string().parse(Papa.parse(label.csv).data[0][0]);
  return <Button onClick={()=>setN(n+1)}>{strFromU8(strToU8(text))} {n}</Button>
}`,
    'src/Button.jsx': 'export function Button(props){return <button {...props}/>}',
    'src/app.css': 'button{color:#123456}',
    'label.json': JSON.stringify({ csv: 'Count,value' }),
    'npm-fflate.js': readFileSync(join(cwd, 'dist', 'vendor', 'npm-fflate.js'), 'utf8'),
  };
  const id = await create(page, 'src/App.tsx', files);
  const share = await page.request.post('/api/artifacts/' + id + '/shares', { data: { rev: 1 } });
  const { token } = await share.json();
  const visitor = await browser.newPage();
  await visitor.goto('/s#' + token);
  for (const target of [page, visitor]) {
    const button = target.frameLocator('iframe').getByRole('button');
    await expect(button).toHaveText('Count 0');
    await expect(button).toHaveCSS('color', 'rgb(18, 52, 86)');
    expect(await button.evaluate(() => self.origin)).toBe('null');
    await button.click();
    await expect(button).toHaveText('Count 1');
    expect(await target.evaluate(() => 'SpaceReact' in globalThis)).toBe(false);
  }
  await visitor.close();
  const saved = await (await page.request.get('/api/artifacts/' + id)).json();
  expect(saved.files).toEqual(files);
});

test('JSX rejects unresolved npm imports offline and accepts a corrected source upload', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1')
      external.push(request.url());
  });
  await create(page, 'Main.jsx', {
    'Main.jsx':
      'import unknown from "missing-widget"; export default function App(){ return <p>{unknown}</p> }',
  });
  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('alert')).toContainText('missing-widget');
  await page.getByRole('button', { name: 'Source', exact: true }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: 'App.tsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('export default function App(){return <h2>Recovered</h2>}'),
  });
  await expect(page.getByLabel('File content')).toHaveValue(/Recovered/);
  await page.getByRole('button', { name: 'Set as entry' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(frame.getByRole('heading')).toHaveText('Recovered');
  expect(external).toEqual([]);
});

test('a React starter keeps other files and commits the selected entry', async ({ page }) => {
  const id = await create(page, 'index.html', { 'index.html': '<p>Existing artifact</p>' });
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await click('Source');
  await click('New file');
  await page.getByRole('button', { name: /Add React starter/ }).click();
  await expect(page.getByLabel('File content')).toHaveValue(/function Counter/);
  await click('Preview');
  const frame = page.frameLocator('iframe');
  await frame.getByRole('button', { name: 'Add one' }).click();
  await expect(frame.getByRole('heading')).toHaveText('1');
  await click('Save');
  await expect(page.getByText('Saved · r2')).toBeVisible();
  const saved = await (await page.request.get('/api/artifacts/' + id)).json();
  expect(saved.entry).toBe('App.tsx');
  expect(saved.files['index.html']).toBe('<p>Existing artifact</p>');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const load = frame.getByRole('button', { name: 'Load saved count' });
  await load.click();
  await click('Allow for this preview');
  await expect(frame.getByRole('status')).toHaveText('Count loaded.');
  await frame.getByRole('button', { name: 'Add one' }).click();
  await frame.getByRole('button', { name: 'Save count' }).click();
  await expect(frame.getByRole('status')).toHaveText('Count saved.');
  await page.reload();
  await load.click();
  await click('Allow for this preview');
  await expect(frame.getByRole('heading')).toHaveText('1');
  const share = await page.request.post('/api/artifacts/' + id + '/shares', { data: { rev: 2 } });
  await page.goto('/s#' + (await share.json()).token);
  await expect(frame.getByRole('heading')).toHaveText('0');
  await expect(load).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
