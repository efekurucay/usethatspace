import type { Artifact } from '../src/model.js';

type Preview = Pick<Artifact, 'entry' | 'files'>;

export async function preparePreview({ entry, files }: Preview, signal?: AbortSignal): Promise<Preview> {
  if (!/\.[jt]sx$/i.test(entry)) return { entry, files };
  signal?.throwIfAborted();
  const worker = new Worker(new URL('./react-worker.ts', import.meta.url), { type: 'module' });
  const controller = new AbortController();
  const stop = () => controller.abort(signal?.reason);
  const timeout = setTimeout(
    () => controller.abort(new Error('React compilation exceeded 10 seconds. Reduce the source size.')),
    10000,
  );
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const code = await new Promise<string>((resolve, reject) => {
      worker.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.code));
      worker.onerror = () => reject(new Error('Could not start the React compiler.'));
      controller.signal.onabort = () => reject(controller.signal.reason);
      worker.postMessage({ entry, files });
    });
    const folder = entry.slice(0, entry.lastIndexOf('/') + 1);
    const page = folder + '.preview.html';
    return {
      entry: page,
      files: {
        ...files,
        [page]:
          '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root">Unable to load the React app. Check the entry and imports.</div><script src="./.preview.js"></script>',
        [folder + '.preview.js']: code,
      },
    };
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', stop);
    worker.terminate();
  }
}
