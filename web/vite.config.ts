import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { defineConfig, normalizePath } from 'vite';

const runtime = buildSync({
  entryPoints: [fileURLToPath(new URL('./react-runtime.ts', import.meta.url))],
  platform: 'browser',
  bundle: true,
  format: 'iife',
  globalName: 'SpaceReact',
  legalComments: 'inline',
  minify: true,
  write: false,
});

function boardFonts(code: string, devRoot?: string) {
  return code.replace(/"\.\/fonts\/[\w-]+\/[\w.-]+\.woff2"/g, (file) => {
    // Use the system's Liberation Sans, without distributing the SDK's 1.05 font binary.
    if (file.startsWith('"./fonts/Liberation/')) return '"local:"';
    if (devRoot) return 'location.origin + ' + JSON.stringify(devRoot + file.slice(2, -1));
    return 'new URL(' + file + ', import.meta.url).href';
  });
}

export default defineConfig({
  // The dev server prebundles the SDK before Vite's asset transform runs.
  optimizeDeps: {
    esbuildOptions: {
      plugins: [
        {
          name: 'excalidraw-local-fonts',
          setup(build) {
            build.onLoad({ filter: /excalidraw[/\\]dist[/\\]dev[/\\].*\.js$/ }, ({ path }) => {
              const root = '/@fs/' + normalizePath(dirname(path));
              return { contents: boardFonts(readFileSync(path, 'utf8'), root) };
            });
          },
        },
      ],
    },
  },
  define: {
    SPACE_REACT_RUNTIME: JSON.stringify(runtime.outputFiles[0].text),
    'window.EXCALIDRAW_EXPORT_SOURCE': JSON.stringify('Use That Space'),
  },
  plugins: [
    {
      name: 'share-cover',
      buildStart() {
        this.emitFile({
          type: 'asset',
          fileName: 'social.jpg',
          source: readFileSync(new URL('../docs/assets/social.jpg', import.meta.url)),
        });
      },
    },
    {
      name: 'excalidraw-local-fonts',
      enforce: 'pre',
      transform(code, id) {
        if (!id.includes('/@excalidraw/excalidraw/dist/') || !id.endsWith('.js')) return;
        // Vite emits hashed, same-origin assets. Absolute font URLs bypass the SDK's CDN fallback.
        const local = boardFonts(code);
        if (code !== local) return local;
      },
      writeBundle({ dir }) {
        if (dir)
          appendFileSync(
            join(dir, 'licenses.txt'),
            '\n' + readFileSync(new URL('../NOTICE', import.meta.url), 'utf8'),
          );
      },
    },
  ],
  // Vite's application license report omits worker-only dependencies.
  worker: {
    plugins: () => [
      {
        name: 'compiler-notices',
        renderChunk: {
          order: 'post',
          handler(code, chunk) {
            const packages = new Set<string>();
            for (const id of chunk.moduleIds) {
              const folder = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(id)?.[1];
              if (folder && !folder.startsWith('\0')) packages.add(folder);
            }
            const notices = [...packages].map(
              (folder) => '/*! ' + readFileSync(folder + '/LICENSE', 'utf8') + ' */',
            );
            return code + '\n' + notices.join('\n');
          },
        },
      },
    ],
  },
  build: { license: { fileName: 'licenses.txt' } },
});
