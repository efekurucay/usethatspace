import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  publicDir: '../dist/web',
  plugins: [cloudflare({ remoteBindings: false })],
});
