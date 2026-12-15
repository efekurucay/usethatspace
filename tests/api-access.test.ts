import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJSON, requestURL } from '../web/api-access.js';

const origin = 'https://space.example.org';
const url = 'https://api.example.org/reports?q=weather';

test('the API prompt only accepts one canonical external HTTPS URL', () => {
  assert.equal(requestURL({ url }, origin).href, url);
  assert.equal(
    requestURL({ url: 'https://API.EXAMPLE.ORG:443/a/../reports?city=İzmir' }, origin).href,
    'https://api.example.org/reports?city=%C4%B0zmir',
  );
  for (const input of [
    null,
    url,
    {},
    { url: 1 },
    { url, method: 'POST' },
    { url, headers: {} },
    { url, body: 'x' },
  ]) {
    assert.throws(() => requestURL(input, origin), /HTTPS/);
  }
  for (const address of [
    'http://api.example.org',
    'https://user:secret@api.example.org',
    'https://api.example.org:8433',
    'https://localhost',
    'https://service.localhost',
    'https://home.local',
    'https://metadata.internal',
    'https://intranet',
    'https://127.0.0.1',
    'https://0x7f000001',
    'https://[::1]',
    'https://example.org.',
    'https://SPACE.EXAMPLE.ORG/api/session',
    'https://space.example.org./',
    'https://api.example.org\\a',
    url + '#section',
    url + '\n',
    url + 'x'.repeat(2048),
  ]) {
    assert.throws(() => requestURL({ url: address }, origin), /HTTPS/, address);
  }
});

test('a reviewed request uses credentialless CORS GET and refuses redirects', async (t) => {
  const controller = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ result: 'ok' }));
  const result = await readJSON(new URL(url), controller.signal);
  assert.deepEqual(result, { result: 'ok' });
  assert.deepEqual(fetch.mock.calls[0].arguments, [
    url,
    {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    },
  ]);
});

test('API responses must be successful, bounded JSON including when streamed', async (t) => {
  const get = () => readJSON(new URL(url), new AbortController().signal);
  const headers = { 'Content-Type': 'application/geo+json; charset=utf-8' };
  let reply = new Response('{"name":"İzmir"}', { headers });
  t.mock.method(globalThis, 'fetch', async () => reply);
  assert.deepEqual(await get(), { name: 'İzmir' });
  reply = new Response('error', { status: 500 });
  await assert.rejects(get(), /HTTP 500/);
  reply = new Response('<html></html>');
  await assert.rejects(get(), /JSON response/);
  reply = new Response('broken', { headers });
  await assert.rejects(get(), /invalid JSON/);
  let cancelled = false;
  reply = new Response(
    new ReadableStream({
      pull(c) {
        c.enqueue(new Uint8Array(65536));
      },
      cancel() {
        cancelled = true;
      },
    }),
    { headers },
  );
  await assert.rejects(get(), /256 KiB/);
  assert.equal(cancelled, true);
});
