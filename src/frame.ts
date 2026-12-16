import { captureCover, jpegCover } from './cover.js';

// The frame has an opaque origin even if a user opens this route directly.
export const framePolicy = [
  'sandbox allow-scripts',
  "default-src 'none'",
  "script-src 'unsafe-inline' data: blob:",
  "style-src 'unsafe-inline' data: blob:",
  'img-src data: blob:',
  'font-src data: blob:',
  'media-src data: blob:',
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ');

function bootstrap(capture: typeof captureCover, encode: typeof jpegCover) {
  const channel = new MessageChannel();
  channel.port1.onmessage = ({
    data,
  }: {
    data: { cover?: boolean; capabilities: boolean; entry: string; files: Record<string, string> };
  }) => {
    const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let serial = 0;
    channel.port1.onmessage = ({ data }) => {
      const operation = pending.get(data?.id);
      if (!operation) return;
      pending.delete(data.id);
      if (data.error) operation.reject(Object.assign(new Error(data.error), { status: data.status }));
      else operation.resolve(data.result);
    };
    function call(op: string, input?: unknown) {
      return new Promise((resolve, reject) => {
        if (pending.size >= 8) throw new Error('Too many requests');
        if (op === 'write') {
          const encoded = JSON.stringify(input, (_key, item) => {
            if (
              (typeof item === 'number' && !Number.isFinite(item)) ||
              ['undefined', 'function', 'symbol', 'bigint'].includes(typeof item) ||
              (item !== null &&
                typeof item === 'object' &&
                !Array.isArray(item) &&
                ![Object.prototype, null].includes(Object.getPrototypeOf(item)))
            )
              throw new Error('Save JSON data only.');
            return item;
          });
          if (encoded.length > 263168 || new TextEncoder().encode(encoded).length > 263168)
            throw new Error('App data exceeds 256 KiB.');
          input = JSON.parse(encoded);
        }
        const id = ++serial;
        channel.port1.postMessage({ id, op, input });
        pending.set(id, { resolve, reject });
      });
    }
    Object.defineProperty(window, 'space', {
      value: Object.freeze({
        canUseServices: data.capabilities === true,
        storage: Object.freeze({
          read: () => call('read'),
          write: (value: unknown, expected: number) => call('write', { value, expected }),
        }),
        request: (input: unknown) =>
          navigator.userActivation?.isActive
            ? call('request', input)
            : Promise.reject(new Error('Start the request from a user action in the preview.')),
      }),
    });
    const { entry, files } = data;
    const root = new URL(entry.split('/').map(encodeURIComponent).join('/'), 'https://bundle.invalid/');
    const mime: Record<string, string> = {
      css: 'text/css',
      js: 'text/javascript',
      mjs: 'text/javascript',
      json: 'application/json',
      svg: 'image/svg+xml',
      html: 'text/html',
    };
    function path(input: string, base = root) {
      try {
        const url = new URL(input, base);
        const name = decodeURIComponent(url.pathname.slice(1));
        if (url.origin === root.origin && Object.hasOwn(files, name)) return name;
      } catch {
        /* Invalid references stay blocked by the content policy. */
      }
    }
    function asset(input: string, base = root): string {
      const name = path(input, base);
      if (!name) return input;
      let value = files[name];
      if (value.startsWith('data:')) return value;
      const type = mime[name.split('.').pop()!] ?? 'text/plain';
      if (type === 'text/css') {
        const sheet = new URL(input, base);
        value = value.replace(/url\(\s*['"]?([^'")]+?)['"]?\s*\)/gi, (original, url) => {
          const file = path(url, sheet);
          return file && !file.endsWith('.css') ? 'url("' + asset(url, sheet) + '")' : original;
        });
      }
      if (data.cover) return 'data:' + type + ';charset=utf-8,' + encodeURIComponent(value);
      return URL.createObjectURL(new Blob([value], { type }));
    }
    window.fetch = async (input, init) => {
      const ref = input instanceof Request ? input.url : String(input);
      const name = path(ref);
      if (!name || (init?.method ?? 'GET').toUpperCase() !== 'GET')
        throw new TypeError('Only bundled assets are available');
      return new Response(files[name], {
        headers: { 'Content-Type': mime[name.split('.').pop()!] ?? 'text/plain' },
      });
    };
    const doc = new DOMParser().parseFromString(files[entry], 'text/html');
    for (const el of doc.querySelectorAll(
      'script[src], link[href], img[src], audio[src], video[src], source[src]',
    )) {
      const attr = el.hasAttribute('src') ? 'src' : 'href';
      el.setAttribute(attr, asset(el.getAttribute(attr)!));
    }
    for (const el of doc.querySelectorAll('base, meta[http-equiv]')) el.remove();
    document.open();
    if (data.cover) {
      window.addEventListener(
        'load',
        () => {
          setTimeout(async () => {
            const cover = await capture(document.documentElement, encode).catch(() => '');
            channel.port1.postMessage({ cover });
          }, 250);
        },
        { once: true },
      );
    }
    document.write('<!doctype html>' + doc.documentElement.outerHTML);
    document.close();
  };
  window.parent.postMessage('uts-frame-ready', '*', [channel.port2]);
}
export const frame =
  '<!doctype html><meta charset="utf-8"><script>(' +
  bootstrap.toString() +
  ')(' +
  captureCover.toString() +
  ',' +
  jpegCover.toString() +
  ')</script>';
