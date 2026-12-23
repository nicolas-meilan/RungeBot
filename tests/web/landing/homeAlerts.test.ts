import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseAlertMessage } from '../../../apps/web/src/content/overlay/baseAlerts';

/** The landing's texts are read as source: they import the panel's about info through an alias only Astro knows. */
const texts = (language: 'en' | 'es') => readFileSync(path.resolve(process.cwd(), `apps/landing/src/i18n/${language}.ts`), 'utf8');
const quoted = (text: string) => `'${text.replace(/'/g, "\\'")}'`;

describe('the alerts the home shows', () => {
  // The home plays the real alert page with these texts: they must be the panel's base alerts, word for word.
  it.each(['en', 'es'] as const)('are the panel\'s base follow and sub alerts in %s', (language) => {
    expect(texts(language)).toContain(`followAlert: ${quoted(baseAlertMessage(language, 'onfollow'))},`);
    expect(texts(language)).toContain(`subAlert: ${quoted(baseAlertMessage(language, 'onsub'))},`);
  });
});
