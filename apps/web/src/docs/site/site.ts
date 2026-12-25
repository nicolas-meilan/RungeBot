import { createContext, useContext } from 'react';
import { DOCS_PAGE_IDS, isDocsPageId, pageNameOf, type DocsLanguage, type DocsPageId, type Recipe } from '../model';
import { DOCS_PAGES } from '../pages';
import { findRecipe, RECIPES } from '../recipes';
import { PAGES_SEO, RECIPES_SEO, type PageSeo } from './seo';

/*
 * The documentation published on the public site (the landing): the same pages as the panel's /docs,
 * prerendered to static HTML in <base>/docs/ (English) and <base>/es/docs/ (Spanish) by
 * scripts/build-docs-site.mjs, then hydrated.
 */

export const DOCS_SITE_LANGUAGES: readonly DocsLanguage[] = ['en', 'es'];

export interface DocsSite {
  language: DocsLanguage;
  /** The router's basepath of each language: '/RungeBot' and '/RungeBot/es' ('/' and '/es' at a domain's root). */
  basepaths: Record<DocsLanguage, string>;
  /** The landing's home of each language, with a trailing slash. */
  homes: Record<DocsLanguage, string>;
}

/** The site of a language, from the landing's base ('/RungeBot/' or '/'). */
export const docsSite = (language: DocsLanguage, siteBase: string): DocsSite => {
  const root = siteBase.replace(/\/+$/, '');
  return {
    language,
    basepaths: { en: root || '/', es: `${root}/es` },
    homes: { en: `${root}/`, es: `${root}/es/` },
  };
};

/** The landing's base, from the assets' base of the build (`<site base>/docs/`). */
export const siteBaseFromAssets = (assetsBase: string): string => assetsBase.replace(/docs\/?$/, '');

/** The language of an address of the site: Spanish under <base>/es/, English otherwise. */
export const siteLanguageOf = (pathname: string, siteBase: string): DocsLanguage => (
  pathname.startsWith(`${siteBase.replace(/\/+$/, '')}/es/`) ? 'es' : 'en'
);

const DocsSiteContext = createContext<DocsSite | null>(null);

export const DocsSiteProvider = DocsSiteContext.Provider;

/** The public site the documentation runs in, or null inside the panel. */
export const useDocsSite = () => useContext(DocsSiteContext);

/** A path of the site's router (without the basepath), with the name of its page and what search engines show of it. */
export interface DocsSitePage {
  path: string;
  /** Its short name, for the breadcrumbs. */
  title: string;
  /** The <title>, before the site's name. */
  seoTitle: string;
  description: string;
  /** The day its facts were checked (YYYY-MM-DD), for search engines. */
  checked?: string;
}

const sitePage = (path: string, title: string, seo: PageSeo): DocsSitePage => ({ path, title, seoTitle: seo.title, description: seo.description });

const pageOf = (language: DocsLanguage, page: DocsPageId): DocsSitePage => (
  { ...sitePage(`/docs/${page}/`, pageNameOf(DOCS_PAGES[language][page]), PAGES_SEO[language][page]), checked: DOCS_PAGES[language][page].checked }
);

const recipeOf = (language: DocsLanguage, { id, content }: Recipe): DocsSitePage => (
  sitePage(`/docs/recipes/${id}/`, content[language].title, RECIPES_SEO[language][id])
);

/** Every page of the documentation in a language: its pages, then its recipes. */
export const docsSitePages = (language: DocsLanguage): DocsSitePage[] => [
  ...DOCS_PAGE_IDS.map((page) => pageOf(language, page)),
  ...RECIPES.map((recipe) => recipeOf(language, recipe)),
];

/** The page of a path of the router, if it is one of the documentation. */
export const docsSitePage = (language: DocsLanguage, path: string): DocsSitePage | undefined => {
  const match = /^\/docs\/([a-z-]+)(?:\/([a-z0-9-]+))?\/?$/.exec(path);
  if (!match) return undefined;
  const [, page, recipeId] = match;
  if (page === 'recipes' && recipeId) {
    const recipe = findRecipe(recipeId);
    return recipe && recipeOf(language, recipe);
  }
  if (recipeId || !isDocsPageId(page)) return undefined;
  return pageOf(language, page);
};

/** The window's title of a page. */
export const docsSiteTitle = (page: DocsSitePage | undefined, docsTitle: string): string => (
  `${page?.seoTitle ?? docsTitle} · RungeBot`
);
