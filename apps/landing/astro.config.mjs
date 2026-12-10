// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { LANDING_BASE, LANDING_SITE } from './site.mjs';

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
    plugins: [tailwindcss()],
  },
});
