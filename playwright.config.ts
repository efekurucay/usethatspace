import { defineConfig } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const baseURL = 'http://127.0.0.1:18786';
process.env.UTS_TEST_TOKEN ??= randomBytes(32).toString('base64url');

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.UTS_TEST_BROWSER },
  },
  webServer: {
    command: 'node dist/server.js',
    url: baseURL + '/healthz',
    env: {
      UTS_PORT: '18786',
      UTS_HOST: '127.0.0.1',
      UTS_ORIGIN: baseURL,
      UTS_DB: ':memory:',
      UTS_OWNER_TOKEN: process.env.UTS_TEST_TOKEN,
    },
    reuseExistingServer: false,
  },
});
