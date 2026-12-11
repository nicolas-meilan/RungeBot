import { describe, expect, it } from 'vitest';
import { buildInstallerLicense, loadLegalTexts } from '../../../scripts/installer-license.mjs';

describe('installer license', () => {
  it('is built from the landing\'s terms and privacy policy, in English and Spanish, with their links and version', async () => {
    const texts = await loadLegalTexts();
    const license = buildInstallerLicense(texts);
    expect(license).toContain(`Version ${texts.LEGAL_VERSION}`);
    for (const language of [texts.en, texts.es]) {
      for (const page of [language.terms, language.privacy]) {
        expect(license).toContain(page.title.toUpperCase());
        expect(license).toContain(page.updated);
        expect(license).toContain(page.intro);
        for (const section of page.sections) {
          expect(license).toContain(section.title);
          for (const paragraph of section.paragraphs) expect(license).toContain(paragraph);
          for (const item of section.items ?? []) expect(license).toContain(`  - ${item}`);
        }
      }
    }
    for (const url of ['https://rungebot.app/terms/', 'https://rungebot.app/privacy/', 'https://rungebot.app/es/terms/', 'https://rungebot.app/es/privacy/']) {
      expect(license).toContain(url);
    }
    expect(license).not.toMatch(/(?<!\r)\n/);
  });

  it('fails when a page\'s date is not the legal version', async () => {
    const texts = await loadLegalTexts();
    expect(() => buildInstallerLicense({ ...texts, LEGAL_VERSION: '2020-01-02' })).toThrow(/LEGAL_VERSION is 2020-01-02/);
    expect(() => buildInstallerLicense({ ...texts, LEGAL_VERSION: 'soon' })).toThrow(/must be a date/);
  });
});
