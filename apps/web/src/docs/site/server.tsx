import { createMemoryHistory } from '@tanstack/react-router';
import { renderToString } from 'react-dom/server';
import i18n from '../../i18n';
import { aiGuide } from '../aiGuide';
import type { DocsLanguage } from '../model';
import { DocsSiteApp } from './DocsSiteApp';
import { createDocsSiteRouter } from './router';
import { docsSite, docsSitePages, docsSiteTitle, DOCS_SITE_LANGUAGES, type DocsSitePage } from './site';

/*
 * The prerender's entry (scripts/build-docs-site.mjs builds it with Vite in SSR mode and calls it):
 * the pages to write and the HTML of each one.
 */

export { aiGuide, DOCS_SITE_LANGUAGES, docsSite, docsSitePages };

export interface RenderedDocsPage {
  /** The body of #root. */
  html: string;
  title: string;
  description: string;
  /** The documentation's name in the page's language, for its breadcrumbs. */
  docsTitle: string;
}

/** Renders one page of the documentation (a path of docsSitePages) in a language. */
export const renderDocsPage = async (language: DocsLanguage, siteBase: string, page: DocsSitePage): Promise<RenderedDocsPage> => {
  await i18n.changeLanguage(language);
  const site = docsSite(language, siteBase);
  const basepath = site.basepaths[language].replace(/\/$/, '');
  const router = createDocsSiteRouter(site, { history: createMemoryHistory({ initialEntries: [`${basepath}${page.path}`] }), isServer: true });
  await router.load();
  const html = renderToString(<DocsSiteApp site={site} router={router} />);
  const docsTitle = i18n.t('docs.title');
  return { html, title: docsSiteTitle(page, docsTitle), description: page.description, docsTitle };
};
