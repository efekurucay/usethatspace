import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { defineConfig } from 'vite';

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

export default defineConfig({
  define: { SPACE_REACT_RUNTIME: JSON.stringify(runtime.outputFiles[0].text) },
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
