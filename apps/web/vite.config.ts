import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const fromHere = (folder: string) => fileURLToPath(new URL(folder, import.meta.url));
const repoRoot = fromHere('../../');

export default defineConfig(({ mode }) => {
  // `yarn dev:web` talks to the server of the repo's .env, on its PORT.
  const { PORT } = loadEnv(mode, repoRoot, '');
  const target = `http://localhost:${PORT || 6789}`;
  // Without changeOrigin: the server compares a write's Origin with its Host, and both are Vite's.
  const proxy = { target, changeOrigin: false };
  return {
    plugins: [react()],
    // The contracts come from their sources (as in Vitest), not from their CommonJS dist.
    resolve: {
      alias: [{ find: /^@twitch-bot\/contracts\/(.*)$/, replacement: `${fromHere('../../libs/contracts/src/')}$1` }],
    },
    // .env of the repo root is read only for the proxy above: nothing reaches the bundle.
    envDir: false,
    server: {
      proxy: {
        '/api': { ...proxy, ws: true },
        '/auth': proxy,
        '/overlay': proxy,
      },
    },
    build: { outDir: 'dist', emptyOutDir: true },
  };
});
