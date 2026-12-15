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

function bootstrap() {
  const channel = new MessageChannel();
  channel.port1.onmessage = ({ data }: { data: { entry: string; files: Record<string, string> } }) => {
    channel.port1.close();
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
    document.write('<!doctype html>' + doc.documentElement.outerHTML);
    document.close();
  };
  window.parent.postMessage('uts-frame-ready', '*', [channel.port2]);
}
export const frame = '<!doctype html><meta charset="utf-8"><script>(' + bootstrap.toString() + ')()</script>';
