interface LegalPage {
  title: string;
  updated: string;
  intro: string;
  sections: readonly { title: string; paragraphs: readonly string[]; items?: readonly string[] }[];
}

interface LegalTexts {
  en: { terms: LegalPage; privacy: LegalPage };
  es: { terms: LegalPage; privacy: LegalPage };
  LEGAL_VERSION: string;
}

export declare function loadLegalTexts(): Promise<LegalTexts>;
export declare function buildInstallerLicense(texts: LegalTexts): string;
export declare function writeInstallerLicense(file: string): Promise<string>;
