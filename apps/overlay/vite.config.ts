import { defineConfig } from 'vite';

export default defineConfig({
  base: '/overlay-app/',
  appType: 'spa',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
  server: { port: 6790 },
});
