// Adds the panel's documentation (/docs) to the landing's build (apps/landing/dist, after `astro build`):
// builds apps/web/src/docs/site with Vite for the browser and for Node, prerenders every page in English
// (<base>/docs/) and Spanish (<base>/es/docs/) with the panel's own components, adds them to the sitemap,
// and checks that every link of those pages reaches a page (and section) of the site.
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';
import { languageScript } from '../apps/landing/language.mjs';
import { analyticsScript } from '../apps/landing/analytics.mjs';
import { LANDING_BASE, LANDING_SITE } from '../apps/landing/site.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = join(repo, 'apps/web');
const dist = join(repo, 'apps/landing/dist');
// Inside a node_modules so the Node build finds React and the rest of the panel's packages.
const work = join(web, 'node_modules/.cache/docs-site');

const siteBase = `${LANDING_BASE.replace(/\/+$/, '')}/`;
const assetsBase = `${siteBase}docs/`;
const absolute = (path) => new URL(path, LANDING_SITE).href;

if (!existsSync(join(dist, 'index.html'))) {
  throw new Error('Build the landing first (astro build): the documentation goes into apps/landing/dist.');
}

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

await rm(work, { recursive: true, force: true });
const viteOptions = { configFile: join(web, 'vite.config.ts'), root: web, base: assetsBase, logLevel: 'warn' };
await build({
  ...viteOptions,
  build: { outDir: join(work, 'client'), emptyOutDir: true, rolldownOptions: { input: join(web, 'src/docs/site/index.html') } },
});
await build({
  ...viteOptions,
  publicDir: false,
  build: { ssr: join(web, 'src/docs/site/server.tsx'), outDir: join(work, 'server'), emptyOutDir: true },
});

// The browser's files (scripts, styles, logo, favicon) go to <base>/docs/; the page template stays out.
// The page is whole without JavaScript: the index's disclosure is native and its links load pages. The script adds
// Copy and moving between pages without reloading, so it loads on the first sign of a visitor (pointer, touch, key,
// focus, scroll), never ahead of the text, styles, and fonts.
const START_EVENTS = ['pointerover', 'pointerdown', 'touchstart', 'keydown', 'focusin', 'scroll'];
const template = (await readFile(join(work, 'client/src/docs/site/index.html'), 'utf8'))
  .replace(/\s*<link rel="modulepreload"[^>]*>/g, '')
  .replace(/<script type="module" crossorigin src="([^"]+)"><\/script>/, (_, src) => [
    '<script>(() => {',
    '  const started = new AbortController();',
    `  const start = () => { started.abort(); import('${src}'); };`,
    `  for (const type of ${JSON.stringify(START_EVENTS)}) addEventListener(type, start, { capture: true, passive: true, signal: started.signal });`,
    '})();</script>',
  ].join('\n    '));
if (!template.includes('import(') || template.includes('type="module"')) {
  throw new Error('The documentation\'s page template changed: its script would load at once.');
}
await rm(join(work, 'client/src'), { recursive: true });
await rm(join(dist, 'docs'), { recursive: true, force: true });
await cp(join(work, 'client'), join(dist, 'docs'), { recursive: true });
await mkdir(join(dist, 'docs/assets'), { recursive: true });
await cp(join(web, 'public/docs/assets'), join(dist, 'docs/assets'), { recursive: true });

const server = await import(pathToFileURL(join(work, 'server/server.js')).href);
// The guide for AI agents, plain Markdown written from the documentation's reference.
await writeFile(join(dist, 'docs/ai.md'), server.aiGuide());
const languageRoot = (language) => (language === 'en' ? siteBase : `${siteBase}${language}/`);
const pageAddress = (language, path) => `${languageRoot(language)}${path.replace(/^\//, '')}`;

// The image a page is shared with: its own (apps/landing/public/og, drawn by the landing's og-image script) or the site's.
const shareImageOf = (language, page) => {
  const own = `og/${page.path.replace(/^\/docs\/|\/$/g, '').replaceAll('/', '-')}-${language}.jpg`;
  return existsSync(join(dist, own)) ? own : 'og.png';
};

const OG_LOCALES = { en: 'en_US', es: 'es_AR' };

// What search engines read of a page (schema.org): where it is in the site, and that it is an article of the guide.
const structuredDataOf = (language, page, { title, description, docsTitle }, pages) => {
  const address = absolute(pageAddress(language, page.path));
  const start = pages[0];
  const recipes = pages.find(({ path }) => path === '/docs/recipes/');
  const crumbs = [
    { name: 'RungeBot', path: '' },
    { name: docsTitle, path: start.path },
    ...(page !== recipes && page.path.startsWith(recipes.path) ? [{ name: recipes.title, path: recipes.path }] : []),
    ...(page !== start ? [{ name: page.title, path: page.path }] : []),
  ];
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map(({ name, path }, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name,
          item: absolute(pageAddress(language, path)),
        })),
      },
      {
        '@type': 'TechArticle',
        headline: title.replace(/ · RungeBot$/, ''),
        description,
        inLanguage: language,
        url: address,
        mainEntityOfPage: address,
        ...(page.checked && { dateModified: page.checked }),
        image: absolute(`${siteBase}${shareImageOf(language, page)}`),
        publisher: { '@type': 'Organization', name: 'RungeBot', url: absolute(siteBase), logo: absolute(`${siteBase}logo.png`) },
      },
    ],
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
};

const headOf = (language, page, rendered, pages) => {
  const { title, description } = rendered;
  const alternates = server.DOCS_SITE_LANGUAGES.map((other) => (
    `<link rel="alternate" hreflang="${other}" href="${absolute(pageAddress(other, page.path))}" />`
  ));
  return [
    // A visitor whose browser prefers Spanish goes from an English page to the same one in Spanish (language.mjs).
    `<script>${languageScript(language === 'en' ? pageAddress('es', page.path) : null)}</script>`,
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    `<link rel="canonical" href="${absolute(pageAddress(language, page.path))}" />`,
    ...alternates,
    `<link rel="alternate" hreflang="x-default" href="${absolute(pageAddress('en', page.path))}" />`,
    `<link rel="icon" href="${assetsBase}favicon.ico" sizes="any" />`,
    `<link rel="icon" type="image/png" href="${assetsBase}logo.png" />`,
    `<link rel="sitemap" href="${siteBase}sitemap-index.xml" />`,
    '<meta property="og:type" content="article" />',
    '<meta property="og:site_name" content="RungeBot" />',
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    `<meta property="og:url" content="${absolute(pageAddress(language, page.path))}" />`,
    `<meta property="og:image" content="${absolute(`${siteBase}${shareImageOf(language, page)}`)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    `<meta property="og:locale" content="${OG_LOCALES[language]}" />`,
    ...server.DOCS_SITE_LANGUAGES.filter((other) => other !== language)
      .map((other) => `<meta property="og:locale:alternate" content="${OG_LOCALES[other]}" />`),
    '<meta name="twitter:card" content="summary_large_image" />',
    structuredDataOf(language, page, rendered, pages),
    // Cloudflare Web Analytics, as on the rest of the landing (only when the build has its token).
    analyticsScript(),
  ].filter(Boolean).join('\n    ');
};

const written = [];
for (const language of server.DOCS_SITE_LANGUAGES) {
  const pages = server.docsSitePages(language);
  for (const page of pages) {
    const rendered = await server.renderDocsPage(language, siteBase, page);
    // React puts its preloads (the logo) before the app; they belong in the head, where hydration skips them.
    const [, preloads, html] = /^((?:<link [^>]*\/>)*)([\s\S]*)$/.exec(rendered.html);
    const document = template
      .replace('<html lang="en">', `<html lang="${language}">`)
      .replace('<!--head-->', `${headOf(language, page, rendered, pages)}\n    ${preloads}`)
      .replace('<!--app-->', html);
    const file = join(dist, pageAddress(language, page.path).slice(siteBase.length), 'index.html');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, document);
    written.push(file);
  }
  // <base>/docs/ opens the first page, as /docs does in the panel.
  const start = pageAddress(language, pages[0].path);
  await writeFile(join(dist, pageAddress(language, '/docs/').slice(siteBase.length), 'index.html'), [
    '<!doctype html>',
    `<html lang="${language}"><head><meta charset="utf-8" /><title>${escapeHtml(pages[0].seoTitle)} · RungeBot</title>`,
    `<link rel="canonical" href="${absolute(start)}" /><meta http-equiv="refresh" content="0; url=${start}" /></head>`,
    `<body><a href="${start}">${start}</a></body></html>`,
  ].join('\n'));
}

// The sitemap: one more file in Astro's index.
const urls = server.docsSitePages('en').map((page) => [
  ...server.DOCS_SITE_LANGUAGES.map((language) => {
    const links = server.DOCS_SITE_LANGUAGES.map((other) => (
      `<xhtml:link rel="alternate" hreflang="${other}" href="${absolute(pageAddress(other, page.path))}"/>`
    )).join('');
    const lastmod = page.checked ? `<lastmod>${page.checked}</lastmod>` : '';
    return `<url><loc>${absolute(pageAddress(language, page.path))}</loc>${lastmod}${links}</url>`;
  }),
].join('')).join('');
await writeFile(join(dist, 'sitemap-docs.xml'), (
  '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
  + `xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls}</urlset>`
));
const sitemapIndex = join(dist, 'sitemap-index.xml');
const index = await readFile(sitemapIndex, 'utf8');
const entry = `<sitemap><loc>${absolute(`${siteBase}sitemap-docs.xml`)}</loc></sitemap>`;
if (!index.includes(entry)) await writeFile(sitemapIndex, index.replace('</sitemapindex>', `${entry}</sitemapindex>`));

// Every link of the documentation and the home that stays on the site must reach a file, and its #section an id there.
const htmlCache = new Map();
const readHtml = async (file) => {
  if (!htmlCache.has(file)) htmlCache.set(file, await readFile(file, 'utf8'));
  return htmlCache.get(file);
};
const broken = [];
for (const file of [...written, join(dist, 'index.html'), join(dist, 'es/index.html')]) {
  const html = await readHtml(file);
  const folder = relative(dist, dirname(file)).replace(/\\/g, '/');
  for (const [, raw] of html.matchAll(/\shref="([^"]*)"/g)) {
    const href = raw.replace(/&amp;/g, '&');
    if (/^[a-z]+:/i.test(href)) continue;
    const [path, hash] = href.split('#');
    const target = path === '' ? `${siteBase}${folder ? `${folder}/` : ''}` : path;
    if (!target.startsWith(siteBase)) {
      broken.push(`${relative(dist, file)}: ${href} (outside the site)`);
      continue;
    }
    const inSite = target.slice(siteBase.length);
    const targetFile = join(dist, inSite.endsWith('/') || inSite === '' ? join(inSite, 'index.html') : inSite);
    if (!existsSync(targetFile)) {
      broken.push(`${relative(dist, file)}: ${href}`);
    } else if (hash && targetFile.endsWith('.html') && !(await readHtml(targetFile)).includes(`id="${hash}"`)) {
      broken.push(`${relative(dist, file)}: ${href} (no #${hash})`);
    }
  }
}
await rm(work, { recursive: true, force: true });
if (broken.length > 0) {
  throw new Error(`Broken links in the documentation or the home:\n${broken.join('\n')}`);
}
const files = await readdir(join(dist, 'docs'));
console.log(`Documentation: ${written.length} pages in ${relative(repo, dist)} (docs/ holds ${files.length} entries).`);
