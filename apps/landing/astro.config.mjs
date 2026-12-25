// @ts-check
import { createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { LANDING_BASE, LANDING_SITE } from './site.mjs';

const alerts = fileURLToPath(new URL('../alerts/', import.meta.url));
const ALERT_FILE = /^\/(alert|clipviewer)\/(index\.html|robot\.webp)$/;

/** The home page shows the alert page, which scripts/join-site.mjs only adds to the published site: `yarn dev:landing` serves it from its app. */
const alertPages = {
  name: 'alert-pages',
  /** @param {import('vite').ViteDevServer} server */
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const file = ALERT_FILE.exec(new URL(request.url ?? '/', 'http://localhost').pathname);
      const path = file && `${alerts}${file[1]}/${file[2]}`;
      if (!path || !existsSync(path)) return next();
      response.setHeader('Content-Type', path.endsWith('.html') ? 'text/html' : 'image/webp');
      createReadStream(path).pipe(response);
    });
  },
};

export default defineConfig({
  site: LANDING_SITE,
  base: LANDING_BASE,
  trailingSlash: 'ignore',
  i18n: {
    locales: ['en', 'es'],
    defaultLocale: 'en',
    routing: { prefixDefaultLocale: false },
  },
  integrations: [
    sitemap({ i18n: { defaultLocale: 'en', locales: { en: 'en', es: 'es' } } }),
  ],
  vite: {
    plugins: [tailwindcss(), alertPages],
  },
});
