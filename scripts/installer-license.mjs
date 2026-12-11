// The license page of the Windows installer, built from the landing's terms of use and privacy policy (en and es),
// the one source of those texts: the installer shows what the site published for its version, without internet.
// Fails when a page's "Last updated" date is not LEGAL_VERSION (apps/web/src/about/aboutInfo.ts), so the texts and
// their version change together. bundle-desktop.mjs writes it to apps/desktop/build/license.txt; run this file
// alone to print it.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://rungebot.app';

/** The landing's texts and LEGAL_VERSION, compiled from their TypeScript sources. */
export const loadLegalTexts = async () => {
  const landing = (file) => JSON.stringify(path.join(root, 'apps', 'landing', 'src', 'i18n', file).replaceAll('\\', '/'));
  const about = path.join(root, 'apps', 'web', 'src', 'about', 'aboutInfo.ts');
  const result = await build({
    stdin: {
      contents: `export { en } from ${landing('en.ts')}; export { es } from ${landing('es.ts')}; export { LEGAL_VERSION } from ${JSON.stringify(about.replaceAll('\\', '/'))};`,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    alias: { '@panel/about': about },
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
};

const formatDate = (version, locale) => new Date(`${version}T00:00:00Z`)
  .toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

const LANGUAGES = {
  en: {
    locale: 'en-US',
    base: SITE,
    heading: 'RungeBot: terms of use and privacy policy',
    version: 'Version',
    accept: 'To install RungeBot, read and accept the terms of use and the privacy policy. They are also on the website:',
  },
  es: {
    locale: 'es-AR',
    base: `${SITE}/es`,
    heading: 'RungeBot: términos de uso y política de privacidad',
    version: 'Versión',
    accept: 'Para instalar RungeBot, lee y acepta los términos de uso y la política de privacidad. También están en el sitio:',
  },
};

const pageText = (page) => [
  page.title.toUpperCase(),
  page.updated,
  '',
  page.intro,
  ...page.sections.flatMap((section) => [
    '',
    section.title,
    ...section.paragraphs,
    ...(section.items ?? []).map((item) => `  - ${item}`),
  ]),
];

/** The license text: both languages, each with the terms and the privacy policy and links to them. */
export const buildInstallerLicense = ({ en, es, LEGAL_VERSION: version }) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(version)) throw new Error(`LEGAL_VERSION must be a date (YYYY-MM-DD), not ${version}.`);
  const blocks = Object.entries({ en, es }).map(([language, texts]) => {
    const words = LANGUAGES[language];
    const date = formatDate(version, words.locale);
    for (const page of [texts.terms, texts.privacy]) {
      if (!page.updated.includes(date)) {
        throw new Error(`${language} "${page.title}" says "${page.updated}", but LEGAL_VERSION is ${version} (${date}). Update both together.`);
      }
    }
    return [
      words.heading,
      `${words.version} ${version}`,
      '',
      words.accept,
      `  ${texts.terms.title}: ${words.base}/terms/`,
      `  ${texts.privacy.title}: ${words.base}/privacy/`,
      '',
      ...pageText(texts.terms),
      '',
      ...pageText(texts.privacy),
    ].join('\r\n');
  });
  return blocks.join('\r\n\r\n' + '='.repeat(60) + '\r\n\r\n') + '\r\n';
};

/** Writes the license (UTF-8 with BOM, which NSIS needs to show accents) and returns its path. */
export const writeInstallerLicense = async (file) => {
  await writeFile(file, '﻿' + buildInstallerLicense(await loadLegalTexts()), 'utf8');
  return file;
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.stdout.write(buildInstallerLicense(await loadLegalTexts()));
}
