import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 200000, chunkSizeWarningLimit: 1500, rolldownOptions: { input: ['index.html', 'study.html'] } },
  server: { host: true },
});
