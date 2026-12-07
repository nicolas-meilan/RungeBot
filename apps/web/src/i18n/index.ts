import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import { en } from './en';
import { es } from './es';

export const LANGUAGES = ['en', 'es'] as const;
export type Language = typeof LANGUAGES[number];

/** Each language named in itself, as the picker shows it. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', es: 'Español' };

/** The last language chosen in this browser: the login screens use it, before there is an account. */
export const LANGUAGE_KEY = 'runge_bot_language';

/** The language an account chose, in this browser (by its database user ID). It stays until the site's data is cleared. */
export const accountLanguageKey = (userId: string): string => `${LANGUAGE_KEY}:${userId}`;

export const isLanguage = (value: unknown): value is Language => LANGUAGES.includes(value as Language);

const readStored = (key: string): Language | undefined => {
  try {
    const value = localStorage.getItem(key);
    return isLanguage(value) ? value : undefined;
  } catch {
    return undefined;
  }
};

const store = (key: string, language: Language) => {
  try {
    localStorage.setItem(key, language);
  } catch {
    // Storage off (private mode): the choice lasts until the page closes.
  }
};

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en }, es: { translation: es } },
    supportedLngs: [...LANGUAGES],
    nonExplicitSupportedLngs: true,
    fallbackLng: 'en',
    // The saved choice first, then the browser's language; the panel saves the choice itself.
    detection: { order: ['localStorage', 'navigator'], lookupLocalStorage: LANGUAGE_KEY, caches: [] },
    interpolation: { escapeValue: false },
  });

const syncDocumentLanguage = (language: string) => {
  if (typeof document !== 'undefined') document.documentElement.lang = language;
};
syncDocumentLanguage(i18n.resolvedLanguage ?? 'en');
i18n.on('languageChanged', syncDocumentLanguage);

/** The language on screen, as one of ours. */
export const currentLanguage = (): Language => (isLanguage(i18n.resolvedLanguage) ? i18n.resolvedLanguage : 'en');

/** Changes the language and remembers it in this browser: for the account, when there is one, and for the login screens. */
export const chooseLanguage = (language: Language, userId?: string) => {
  store(LANGUAGE_KEY, language);
  if (userId !== undefined) store(accountLanguageKey(userId), language);
  void i18n.changeLanguage(language);
};

/**
 * Applies the language the account chose in this browser. An account without one keeps the language
 * on screen (the one chosen at the login, or the browser's) and saves it as its own.
 */
export const applyAccountLanguage = (userId: string) => {
  const stored = readStored(accountLanguageKey(userId));
  if (!stored) {
    store(accountLanguageKey(userId), currentLanguage());
    return;
  }
  store(LANGUAGE_KEY, stored);
  if (stored !== currentLanguage()) void i18n.changeLanguage(stored);
};

export default i18n;
