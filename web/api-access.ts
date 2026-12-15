import { apiDestination } from '../src/api-request.js';

const maxBytes = 256 * 1024;

export function requestURL(input: unknown, origin: string) {
  if (
    input &&
    typeof input === 'object' &&
    !Array.isArray(input) &&
    Object.hasOwn(input, 'url') &&
    Object.keys(input).length === 1
  ) {
    const { url } = input as { url: unknown };
    if (typeof url === 'string') {
      const target = apiDestination(url, origin);
      if (target) return target;
    }
  }
  throw Error('Expected { url } with a public HTTPS address outside this workspace.');
}

export async function readJSON(url: URL, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url.href, {
    method: 'GET',
    mode: 'cors',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal,
  }).catch(() => {
    throw Error('Could not reach the API. Check connectivity, CORS and redirects.');
  });
  if (!response.ok) throw Error('The API returned HTTP ' + response.status + '.');
  const mime = response.headers.get('content-type')?.split(';')[0].trim();
  if (!response.body || !mime || !/^application\/(?:[\w.-]+\+)?json$/i.test(mime))
    throw Error('Expected a JSON response.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let total = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > maxBytes) {
      void reader.cancel().catch(() => {});
      throw Error('The API response exceeds 256 KiB.');
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    throw Error('The API returned invalid JSON.');
  }
}
