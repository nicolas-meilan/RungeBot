// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// Where the site is served. GitHub Pages by default; a custom domain sets LANDING_SITE (and LANDING_BASE=/).
const site = process.env.LANDING_SITE ?? 'https://nicolas-meilan.github.io';
const base = process.env.LANDING_BASE ?? '/RungeBot';

export default defineConfig({
  site,
  base,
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
    plugins: [tailwindcss()],
  },
});
