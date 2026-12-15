import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'use-that-space',
    entrypoint: './worker.ts',
    compatibilityDate: '2026-12-01',
    assets: { runWorkerFirst: true, htmlHandling: 'none' },
    env: {
      DB: bindings.d1({ name: 'use-that-space' }),
      FILES: bindings.r2({ name: 'use-that-space-files' }),
      ASSETS: bindings.assets(),
      UTS_ORIGIN: bindings.secret(),
      UTS_OWNER_TOKEN: bindings.secret(),
      UTS_AGENT_DEFAULT: bindings.secret(),
    },
  },
});
