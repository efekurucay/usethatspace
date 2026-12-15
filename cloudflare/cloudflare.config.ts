import { bindings, defineConfig } from 'cf/config';

const domain = process.env.UTS_DOMAIN;
const storage = process.env.UTS_FILE_STORE || 'r2';
if (!['d1', 'r2'].includes(storage)) throw new Error('Set UTS_FILE_STORE to d1 or r2.');

export default defineConfig({
  worker: {
    name: 'use-that-space',
    entrypoint: './worker.ts',
    ...(domain ? { domains: [domain], workersDev: false, previewUrls: false } : {}),
    compatibilityDate: '2026-12-01',
    assets: { runWorkerFirst: true, htmlHandling: 'none' },
    env: {
      DB: bindings.d1({ name: 'use-that-space' }),
      ...(storage === 'r2' ? { FILES: bindings.r2({ name: 'use-that-space-files' }) } : {}),
      ASSETS: bindings.assets(),
      UTS_ORIGIN: bindings.secret(),
      UTS_OWNER_TOKEN: bindings.secret(),
      UTS_AGENT_DEFAULT: bindings.secret(),
    },
  },
});
