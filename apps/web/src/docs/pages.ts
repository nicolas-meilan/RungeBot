import { COMPARISONS_EN } from './comparisons.en';
import { COMPARISONS_ES } from './comparisons.es';
import type { DocsLanguage, DocsPage, DocsPageId, ExampleBlock } from './model';
import { PAGES_EN } from './pages.en';
import { PAGES_ES } from './pages.es';

export const DOCS_PAGES: Record<DocsLanguage, Record<DocsPageId, DocsPage>> = {
  en: { ...PAGES_EN, ...COMPARISONS_EN },
  es: { ...PAGES_ES, ...COMPARISONS_ES },
};

/** Every example block of every page, with where it is (for the tests). */
export const allExamples = (): Array<{ language: DocsLanguage; page: DocsPageId; index: number; example: ExampleBlock }> => (
  (Object.entries(DOCS_PAGES) as Array<[DocsLanguage, Record<DocsPageId, DocsPage>]>).flatMap(([language, pages]) => (
    (Object.entries(pages) as Array<[DocsPageId, DocsPage]>).flatMap(([page, { blocks }]) => blocks
      .filter((block): block is ExampleBlock => block.type === 'example')
      .map((example, index) => ({ language, page, index, example })))
  ))
);
