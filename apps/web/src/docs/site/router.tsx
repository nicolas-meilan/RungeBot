import { createRootRoute, createRoute, createRouter, Outlet, useRouterState, type RouterHistory } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { DocsIndexRoute, DocsLayout, DocsPageRoute, RecipeRoute } from '../DocsPages';
import { docsSitePage, docsSiteTitle, useDocsSite, type DocsSite } from './site';

/** Keeps the window's title on the open page while moving between pages. */
const SiteRoot = () => {
  const { t } = useTranslation();
  const site = useDocsSite();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => {
    if (site) document.title = docsSiteTitle(docsSitePage(site.language, pathname), t('docs.title'));
  }, [site, pathname, t]);
  return <Outlet />;
};

/** The panel's /docs routes, alone, under the basepath of one language of the site. Not lazy: the prerender renders them at once. */
export const createDocsSiteRouter = (site: DocsSite, { history, isServer }: { history?: RouterHistory; isServer?: boolean } = {}) => {
  const rootRoute = createRootRoute({ component: SiteRoot });
  const docsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/docs', component: DocsLayout });
  const routeTree = rootRoute.addChildren([
    docsRoute.addChildren([
      createRoute({ getParentRoute: () => docsRoute, path: '/', component: DocsIndexRoute }),
      createRoute({ getParentRoute: () => docsRoute, path: '/$page', component: DocsPageRoute }),
      createRoute({ getParentRoute: () => docsRoute, path: '/recipes/$recipeId', component: RecipeRoute }),
    ]),
  ]);
  // GitHub Pages serves each page from <path>/index.html: links end in a slash so they need no redirect.
  return createRouter({ routeTree, history, isServer, basepath: site.basepaths[site.language], trailingSlash: 'always' });
};

/**
 * Gets the browser's router ready to hydrate a prerendered page: loads its page and marks it as hydrating
 * (what TanStack's own SSR hydration does), so it renders the tree of the server, without the Suspense
 * boundaries it adds otherwise. Its first render puts the window at the top (or the #section); the visitor
 * may have scrolled before it hydrated, so the window goes back where it was.
 */
export const prepareDocsSiteHydration = async (router: ReturnType<typeof createDocsSiteRouter>) => {
  await router.load();
  router.ssr = { manifest: undefined };
  const { scrollX, scrollY } = window;
  const unsubscribe = router.subscribe('onRendered', () => {
    unsubscribe();
    window.scrollTo(scrollX, scrollY);
  });
};
