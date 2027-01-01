// @ts-check
import { createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { LANDING_BASE, LANDING_SITE } from './site.mjs';

const alerts = fileURLToPath(new URL('../alerts/', import.meta.url));
const ALERT_FILE = /^\/(alert|clipviewer)\/(index\.html|robot\.webp)$/;

const giveaways = fileURLToPath(new URL('../giveaways/', import.meta.url));
const BATTLE_FILE = /^\/giveaways\/((?:engine|[a-z]+)\/[a-z-]+\.(html|js|css|woff2))$/;
/** @type {Record<string, string>} */
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', webp: 'image/webp' };

/** The home page shows the alert page and a battle, which scripts/join-site.mjs only adds to the published site: `yarn dev:landing` serves them from their apps. */
const overlayPages = {
  name: 'overlay-pages',
  /** @param {import('vite').ViteDevServer} server */
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      const alert = ALERT_FILE.exec(pathname);
      const battle = BATTLE_FILE.exec(pathname);
      const path = alert ? `${alerts}${alert[1]}/${alert[2]}` : battle && `${giveaways}${battle[1]}`;
      if (!path || !existsSync(path)) return next();
      response.setHeader('Content-Type', TYPES[path.slice(path.lastIndexOf('.') + 1)] ?? 'application/octet-stream');
      createReadStream(path).pipe(response);
    });
  },
};

/** Other addresses people may type or link for the draw of a list of names: they send to the main one of their language. */
const PICKER_ALIASES = {
  'es/sorteo-online/': ['es/sorteo', 'es/ruleta-de-nombres', 'es/sorteo-con-batalla'],
  'random-name-picker/': ['giveaway', 'name-picker', 'giveaway-picker'],
};
const redirects = Object.fromEntries(Object.entries(PICKER_ALIASES).flatMap(
  ([target, aliases]) => aliases.map((alias) => [`/${alias}`, `${LANDING_BASE.replace(/\/$/, '')}/${target}`]),
));

export default defineConfig({
  site: LANDING_SITE,
  redirects,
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
    plugins: [tailwindcss(), overlayPages],
  },
});
