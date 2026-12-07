import type { en } from './en';

// Typed keys: t('...') only takes keys that exist in en.ts.
declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: typeof en };
  }
}
