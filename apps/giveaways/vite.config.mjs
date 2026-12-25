// The battles of the giveaways (https://rungebot.app/giveaways/): pages that open inside the overlay. Each folder with an
// index.html is one battle, built with hashed files at the same address. The catalog and the pictures are in public/.
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const skipped = new Set(['node_modules', 'dist', 'public']);
const pages = readdirSync(root)
  .filter((name) => !skipped.has(name) && existsSync(`${root}${name}/index.html`))
  .map((name) => `${root}${name}/index.html`);

export default defineConfig({
  root,
  // Relative: the site may be published under a path.
  base: './',
  appType: 'mpa',
  server: { port: 6791 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    rolldownOptions: { input: pages },
  },
});
