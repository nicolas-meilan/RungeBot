// The language the site shows a visitor. The address decides it (English at <base>/, Spanish at <base>/es/), but an
// English page sends a visitor whose browser prefers Spanish to the same page in Spanish, unless they chose English
// with the EN/ES switch. Never the other way: a link to a Spanish page is kept, and crawlers (English) index both.
// The script goes inline in the head of every page of the landing (Base.astro) and of its guide
// (scripts/build-docs-site.mjs), so it runs before the page is drawn.

/** Where the EN/ES switch keeps the visitor's choice (links with data-site-language). */
export const LANGUAGE_KEY = 'rungebot-site-language';

/** The visitor's language: the one chosen with the switch, else the first of the browser's the site has, else English. */
export function preferredLanguage(stored, languages) {
  if (stored === 'en' || stored === 'es') return stored;
  for (const tag of languages) {
    const language = String(tag).split('-')[0].toLowerCase();
    if (language === 'en' || language === 'es') return language;
  }
  return 'en';
}

// Runs in the visitor's browser, serialized into the page: it may use only its arguments and the browser's globals.
const run = (spanishUrl, key, preferred) => {
  let stored = null;
  try {
    stored = localStorage.getItem(key);
  } catch {
    // Storage blocked: the browser's language decides.
  }
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[data-site-language]') : null;
    if (!link) return;
    try {
      localStorage.setItem(key, link.getAttribute('data-site-language'));
    } catch {
      // Storage blocked: the choice lasts this page only.
    }
  });
  const languages = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
  if (spanishUrl && preferred(stored, languages) === 'es') {
    location.replace(spanishUrl + location.search + location.hash);
  }
};

/** The inline script of a page: spanishUrl is the same page in Spanish on an English page, null on a Spanish one. */
export function languageScript(spanishUrl) {
  return `(${run})(${JSON.stringify(spanishUrl)}, ${JSON.stringify(LANGUAGE_KEY)}, ${preferredLanguage});`;
}
