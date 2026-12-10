import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_KEY, languageScript, preferredLanguage } from '../../../apps/landing/language.mjs';

describe('preferredLanguage', () => {
  it('takes the first of the browser\'s languages the site has', () => {
    expect(preferredLanguage(null, ['es-AR', 'en'])).toBe('es');
    expect(preferredLanguage(null, ['ES'])).toBe('es');
    expect(preferredLanguage(null, ['es-419'])).toBe('es');
    expect(preferredLanguage(null, ['en-US', 'es'])).toBe('en');
    expect(preferredLanguage(null, ['pt-BR', 'es', 'en'])).toBe('es');
  });

  it('falls back to English without a language the site has', () => {
    expect(preferredLanguage(null, ['pt-BR', 'fr'])).toBe('en');
    expect(preferredLanguage(null, [])).toBe('en');
    expect(preferredLanguage(null, [''])).toBe('en');
  });

  it('keeps the language chosen with the switch over the browser\'s', () => {
    expect(preferredLanguage('en', ['es-AR'])).toBe('en');
    expect(preferredLanguage('es', ['en-US'])).toBe('es');
    expect(preferredLanguage('fr', ['es-AR'])).toBe('es');
  });
});

describe('languageScript', () => {
  const SPANISH = '/es/privacy/';
  let replace: ReturnType<typeof vi.fn>;
  let listeners: AbortController;

  const runScript = (spanishUrl: string | null, languages: string[]) => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
    new Function(languageScript(spanishUrl))();
  };

  beforeEach(() => {
    listeners = new AbortController();
    // The script's listener would outlive the test: tie it to one that is removed afterwards.
    const add = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => (
      add(type, listener, { ...(typeof options === 'object' ? options : {}), signal: listeners.signal })
    ));
    replace = vi.fn();
    vi.stubGlobal('location', { ...window.location, search: '?ref=x', hash: '#faq', replace });
    localStorage.clear();
  });

  afterEach(() => {
    listeners.abort();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('sends a browser that prefers Spanish to the Spanish page, with its query and section', () => {
    runScript(SPANISH, ['es-AR', 'en']);
    expect(replace).toHaveBeenCalledWith('/es/privacy/?ref=x#faq');
  });

  it('stays on the English page for other browsers', () => {
    runScript(SPANISH, ['en-US', 'es']);
    runScript(SPANISH, ['pt-BR']);
    expect(replace).not.toHaveBeenCalled();
  });

  it('never leaves a Spanish page', () => {
    runScript(null, ['en-US']);
    runScript(null, ['es-AR']);
    expect(replace).not.toHaveBeenCalled();
  });

  it('stays in English when the visitor chose it', () => {
    localStorage.setItem(LANGUAGE_KEY, 'en');
    runScript(SPANISH, ['es-AR']);
    expect(replace).not.toHaveBeenCalled();
  });

  it('keeps the language picked with the switch, and only that', () => {
    runScript(null, ['es-AR']);
    document.body.innerHTML = '<a href="/privacy/" data-site-language="en"><span>EN</span></a><a href="/es/terms/">x</a>';
    document.querySelector('a[href="/es/terms/"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
    document.querySelector('span')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe('en');
  });

  it('works without storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    runScript(SPANISH, ['es']);
    expect(replace).toHaveBeenCalledWith('/es/privacy/?ref=x#faq');
    document.body.innerHTML = '<a href="/privacy/" data-site-language="en">EN</a>';
    expect(() => document.querySelector('a')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))).not.toThrow();
  });
});
