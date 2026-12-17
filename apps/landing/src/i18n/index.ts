import { getRelativeLocaleUrl } from 'astro:i18n';
import { en } from './en';
import { es } from './es';
import type { Messages } from './types';

export const LOCALES = ['en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', es: 'Español' };

const MESSAGES: Record<Locale, Messages> = { en, es };

export function toLocale(value: string | undefined): Locale {
  return value === 'es' ? 'es' : 'en';
}

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale];
}

/** The URL of a page of the site in a language (base and language prefix included); page is '' for the home. */
export function pageUrl(locale: Locale, page: string): string {
  return getRelativeLocaleUrl(locale, page);
}

/**
 * A page of the user guide in a language ('ai', 'recipes/dice'): the panel's documentation, prerendered into
 * <base>/docs/ and <base>/es/docs/ by scripts/build-docs-site.mjs after the Astro build (not served by `astro dev`).
 */
export function guidePageUrl(locale: Locale, page: string): string {
  return `${pageUrl(locale, '').replace(/\/?$/, '/')}docs/${page}/`;
}

/** The first page of the user guide in a language. */
export function guideUrl(locale: Locale): string {
  return guidePageUrl(locale, 'start');
}

/** The page of the current URL, without the base and the language prefix: '', 'privacy', 'terms'. */
export function currentPage(url: URL): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '');
  const path = url.pathname.startsWith(base) ? url.pathname.slice(base.length) : url.pathname;
  return path.replace(/^\/+/, '').replace(/^es(\/|$)/, '').replace(/\/+$/, '');
}
