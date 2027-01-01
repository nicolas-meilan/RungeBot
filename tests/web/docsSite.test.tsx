import { createMemoryHistory } from '@tanstack/react-router';
import { within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import i18n from '../../apps/web/src/i18n';
import { COMPARISON_PAGE_IDS, COMPARISONS_CHECKED, DOCS_PAGE_IDS } from '../../apps/web/src/docs/model';
import { RECIPES } from '../../apps/web/src/docs/recipes';
import { DocsSiteApp } from '../../apps/web/src/docs/site/DocsSiteApp';
import { createDocsSiteRouter, prepareDocsSiteHydration } from '../../apps/web/src/docs/site/router';
import { renderDocsPage } from '../../apps/web/src/docs/site/server';
import { RECIPES_SEO } from '../../apps/web/src/docs/site/seo';
import { docsSite, docsSitePage, docsSitePages, siteBaseFromAssets, siteLanguageOf } from '../../apps/web/src/docs/site/site';

const SITE_BASE = '/RungeBot/';

/** Puts a prerendered page in the document, at its address, as the browser gets it. */
const loadPrerendered = (address: string, html: string) => {
  window.history.replaceState(null, '', address);
  const root = document.createElement('div');
  root.id = 'root';
  root.innerHTML = html;
  document.body.replaceChildren(root);
  return root;
};

describe('documentation on the public site', () => {
  it('has a page per documentation page and recipe, in each language', () => {
    for (const language of ['en', 'es'] as const) {
      const paths = docsSitePages(language).map(({ path }) => path);
      expect(paths).toEqual([
        ...DOCS_PAGE_IDS.map((page) => `/docs/${page}/`),
        ...RECIPES.map(({ id }) => `/docs/recipes/${id}/`),
      ]);
    }
    expect(docsSitePage('es', '/docs/lists')?.title).toBe('Listas');
    expect(docsSitePage('en', '/docs/nothing/')).toBeUndefined();
    expect(docsSitePage('en', '/docs/recipes/nothing/')).toBeUndefined();
  });

  it('links the giveaway guide to the list draw of the website, in a window apart', async () => {
    for (const [language, address] of [['es', 'https://rungebot.app/es/sorteo-online/'], ['en', 'https://rungebot.app/random-name-picker/']] as const) {
      const page = docsSitePage(language, '/docs/giveaways/')!;
      const { html } = await renderDocsPage(language, SITE_BASE, page);
      // The same link shows inside the app: a new window is what makes the desktop open it in the browser.
      expect(html).toMatch(new RegExp(`<a href="${address}" target="_blank"`));
    }
  });

  it('gives search engines a title and a description of its own for every page, short enough to show whole', () => {
    for (const language of ['en', 'es'] as const) {
      const pages = docsSitePages(language);
      for (const { path, seoTitle, description } of pages) {
        expect(`${seoTitle} · RungeBot`.length, `${language}${path}: ${seoTitle}`).toBeLessThanOrEqual(65);
        expect(description.length, `${language}${path}: ${description}`).toBeGreaterThanOrEqual(80);
        expect(description.length, `${language}${path}: ${description}`).toBeLessThanOrEqual(155);
        expect(`${seoTitle} ${description}`, `${language}${path}`).toContain('Twitch');
      }
      expect(new Set(pages.map(({ seoTitle }) => seoTitle)).size).toBe(pages.length);
      expect(new Set(pages.map(({ description }) => description)).size).toBe(pages.length);
      expect(Object.keys(RECIPES_SEO[language]).sort()).toEqual(RECIPES.map(({ id }) => id).sort());
    }
  });

  it('finds its addresses from the base of the landing', () => {
    expect(siteBaseFromAssets('/RungeBot/docs/')).toBe('/RungeBot/');
    expect(siteBaseFromAssets('/docs/')).toBe('/');
    expect(siteLanguageOf('/RungeBot/es/docs/lists/', '/RungeBot/')).toBe('es');
    expect(siteLanguageOf('/RungeBot/docs/lists/', '/RungeBot/')).toBe('en');
    expect(siteLanguageOf('/es/docs/lists/', '/')).toBe('es');
    expect(docsSite('es', '/RungeBot/')).toEqual({
      language: 'es',
      basepaths: { en: '/RungeBot', es: '/RungeBot/es' },
      homes: { en: '/RungeBot/', es: '/RungeBot/es/' },
    });
    expect(docsSite('en', '/')).toEqual({
      language: 'en',
      basepaths: { en: '/', es: '/es' },
      homes: { en: '/', es: '/es/' },
    });
  });

  it('prerenders a page in its language, with the landing instead of the panel', async () => {
    const page = docsSitePage('es', '/docs/functions/')!;
    const { html, title, description } = await renderDocsPage('es', SITE_BASE, page);
    expect(title).toBe('Funciones para comandos de Twitch: azar y más · RungeBot');
    expect(description).toBe(page.description);
    const root = loadPrerendered('/RungeBot/es/docs/functions/', html);
    expect(root.querySelector('h1')?.textContent).toBe('Funciones para comandos de Twitch');
    const links = [...root.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    expect(links).toContain('/RungeBot/es/docs/lists/');
    expect(links).toContain('/RungeBot/es/docs/functions/#if');
    expect(links).toContain('/RungeBot/docs/functions/');
    expect(links).toContain('/RungeBot/es/');
    expect(links).toContain('/RungeBot/es/#donate');
    // The language menu is the landing's: a <details> with a link to the same page in each language.
    const languageMenu = root.querySelector('header details')!;
    expect(languageMenu.querySelector('summary')?.textContent).toBe('Español');
    const languages = [...languageMenu.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')]);
    expect(languages).toEqual([['English', '/RungeBot/docs/functions/', null], ['Español', '/RungeBot/es/docs/functions/', 'true']]);
    expect(links.some((href) => href?.startsWith('/docs'))).toBe(false);
    expect(root.textContent).toContain('Descargar');
    expect(root.textContent).not.toContain('Iniciar sesión');
  });

  it('says in a recipe what RungeBot is, that the commands come ready, and where to download it', async () => {
    const { html } = await renderDocsPage('es', SITE_BASE, docsSitePage('es', '/docs/recipes/followage/')!);
    const article = loadPrerendered('/RungeBot/es/docs/recipes/followage/', html).querySelector('article')!;
    expect(article.textContent).toContain('RungeBot, un bot de Twitch gratis que se instala en tu PC');
    expect(article.textContent).toContain('busca !followage, !followagede y crea el que quieras');
    expect(within(article).getByRole('link', { name: 'Descargar RungeBot' }).getAttribute('href')).toBe('/RungeBot/es/');
    expect(within(article).getByRole('link', { name: 'Primeros pasos' }).getAttribute('href')).toBe('/RungeBot/es/docs/start/');
  });

  it('lists the comparisons with other bots in the index, each with the day its facts were checked', async () => {
    for (const [language, shown] of [['en', 'December 28, 2026'], ['es', '28 de diciembre de 2026']] as const) {
      const base = language === 'en' ? SITE_BASE : `${SITE_BASE}es/`;
      for (const id of COMPARISON_PAGE_IDS) {
        const page = docsSitePage(language, `/docs/${id}/`)!;
        expect(page.checked).toBe(COMPARISONS_CHECKED);
        const root = loadPrerendered(`${base}docs/${id}/`, (await renderDocsPage(language, SITE_BASE, page)).html);
        const time = root.querySelector('article time')!;
        expect(time.getAttribute('datetime')).toBe(COMPARISONS_CHECKED);
        expect(time.textContent).toContain(shown);
        const menu = root.querySelector('nav')!;
        for (const other of COMPARISON_PAGE_IDS) expect(menu.querySelector(`a[href="${base}docs/${other}/"]`), other).toBeTruthy();
      }
    }
    expect(docsSitePage('en', '/docs/lists/')?.checked).toBeUndefined();
  });

  it('hydrates a prerendered page without differences, then moves between pages in the browser', async () => {
    const page = docsSitePage('en', '/docs/recipes/dice/')!;
    const { html } = await renderDocsPage('en', SITE_BASE, page);
    const root = loadPrerendered('/RungeBot/docs/recipes/dice/', html);
    await i18n.changeLanguage('en');
    const site = docsSite('en', SITE_BASE);
    const router = createDocsSiteRouter(site, { history: createMemoryHistory({ initialEntries: ['/RungeBot/docs/recipes/dice/'] }) });
    await prepareDocsSiteHydration(router);
    const errors: unknown[] = [];
    await act(async () => {
      hydrateRoot(root, <DocsSiteApp site={site} router={router} />, { onRecoverableError: (error) => errors.push(error) });
    });
    expect(errors).toEqual([]);
    expect(root.querySelector('h1')?.textContent).toBe(page.title);
    expect(document.title).toBe('Twitch dice command with any number of sides · RungeBot');

    const menu = within(root).getAllByRole('navigation', { name: 'Documentation' })[0];
    await userEvent.click(within(menu).getByRole('link', { name: 'Lists' }));
    expect(await within(root).findByRole('heading', { level: 1, name: 'How to make queues, counters, and rankings on Twitch' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/docs/lists/');
    expect(document.title).toBe('Queues, counters, and rankings for Twitch chat · RungeBot');
  });
});
