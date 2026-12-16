import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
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
    plugins: [react(), tailwindcss()],
    // The contracts come from their sources (as in Vitest), not from their CommonJS dist.
    resolve: {
      alias: [{ find: /^@runge-bot\/contracts\/(.*)$/, replacement: `${fromHere('../../libs/contracts/src/')}$1` }],
    },
    // .env of the repo root is read only for the proxy above: nothing reaches the bundle.
    envDir: false,
    server: {
      proxy: {
        '/api': { ...proxy, ws: true },
        '/auth': proxy,
        '/overlay': proxy,
        '/overlay-app': proxy,
        '/overlay-assets': proxy,
        '/events': { ...proxy, ws: true },
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      // The libraries go in files of their own: they rarely change, so the browser keeps them between versions.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
              { name: 'tanstack', test: /node_modules[\\/]@tanstack[\\/]/ },
              { name: 'radix', test: /node_modules[\\/]@radix-ui[\\/]/ },
              { name: 'i18n', test: /node_modules[\\/](i18next|i18next-browser-languagedetector|react-i18next)[\\/]/ },
              { name: 'zod', test: /node_modules[\\/]zod[\\/]/ },
              // What every code editor shares goes first, so the fields with variables load it without the overlay's languages.
              { name: 'codemirror', test: /node_modules[\\/](codemirror|@codemirror[\\/](autocomplete|commands|language|lint|search|state|view)|@lezer[\\/](common|highlight|lr)|crelt|style-mod|w3c-keyname)[\\/]/ },
              // The overlay's editors load on demand; each language gets its own file to stay under the size warning.
              { name: 'codemirror-javascript', test: /node_modules[\\/](@codemirror[\\/]lang-javascript|@lezer[\\/]javascript)[\\/]/ },
              { name: 'codemirror-html', test: /node_modules[\\/](@codemirror[\\/]lang-html|@lezer[\\/]html)[\\/]/ },
              { name: 'codemirror-css', test: /node_modules[\\/](@codemirror[\\/]lang-css|@lezer[\\/]css)[\\/]/ },
              { name: 'tiptap', test: /node_modules[\\/](@tiptap|prosemirror-[a-z-]+|orderedmap|rope-sequence|linkifyjs)[\\/]/ },
              { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/ },
            ],
          },
        },
      },
    },
  };
});
