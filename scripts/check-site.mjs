// What must be true of the built site before it is published, for search engines and for its visitors. Runs at the end of
// `yarn build:site`, so a pull request fails before the site changes: every page of the sitemap has a title and a
// description of its own, names itself as canonical and its other language, and can be indexed; no page is left out of
// the sitemap; and every link of those pages and of llms.txt reaches a file (and its #section an id) of the site.
import { readdir, readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDING_BASE, LANDING_SITE } from '../apps/landing/site.mjs';
import { fileOf, headOf, locations, readSitemaps, withoutCode } from './site-pages.mjs';

const LANGUAGES = ['en', 'es'];
/** Pages that open inside the overlay (join-site.mjs): nobody searches for them. */
const NOT_FOR_SEARCH = /^(alert|clipviewer|giveaways)\//;

export const checkSite = async (options) => {
  const { dist, site } = options;
  const problems = [];
  const addresses = (await readSitemaps(options)).flatMap(({ xml }) => locations(xml));
  const contents = new Map();
  const read = async (file) => {
    if (!contents.has(file)) contents.set(file, await readFile(file, 'utf8'));
    return contents.get(file);
  };
  const name = (file) => relative(dist, file).replace(/\\/g, '/');

  const pages = new Map();
  for (const address of addresses) {
    const file = fileOf(address, options);
    if (!file || !existsSync(file)) problems.push(`${address}: in the sitemap, but not in the build`);
    else pages.set(address, { file, ...headOf(await read(file)) });
  }

  const taken = { title: new Map(), description: new Map() };
  for (const [address, page] of pages) {
    for (const key of ['title', 'description']) {
      if (!page[key]) problems.push(`${address}: no ${key}`);
      else if (taken[key].has(page[key])) problems.push(`${address}: same ${key} as ${taken[key].get(page[key])}`);
      else taken[key].set(page[key], address);
    }
    if (page.noindex) problems.push(`${address}: in the sitemap, but noindex`);
    if (page.canonicals.length !== 1 || page.canonicals[0] !== address) {
      problems.push(`${address}: its canonical must be itself, not ${page.canonicals.join(', ') || 'missing'}`);
    }
    const own = LANGUAGES.find((language) => page.alternates[language] === address);
    if (!own) problems.push(`${address}: no hreflang names it`);
    if (!page.alternates['x-default']) problems.push(`${address}: no hreflang x-default`);
    for (const language of LANGUAGES) {
      const other = page.alternates[language];
      if (!other) problems.push(`${address}: no hreflang ${language}`);
      else if (!pages.has(other)) problems.push(`${address}: its ${language} page ${other} is not in the sitemap`);
      else if (own && pages.get(other).alternates[own] !== address) problems.push(`${address}: ${other} does not link back`);
    }
  }

  const listed = new Set([...pages.values()].map(({ file }) => file));
  for (const path of await readdir(dist, { recursive: true })) {
    const inSite = path.replace(/\\/g, '/');
    if (!inSite.endsWith('.html') || inSite === '404.html' || NOT_FOR_SEARCH.test(inSite)) continue;
    const file = join(dist, path);
    if (listed.has(file)) continue;
    const head = headOf(await read(file));
    if (!head.redirect && !head.noindex) problems.push(`${inSite}: a page that is not in the sitemap`);
  }

  const checkLink = async (from, href, address) => {
    let url;
    try {
      url = new URL(href, address);
    } catch {
      problems.push(`${from}: ${href} is not an address`);
      return;
    }
    if (url.origin !== new URL(site).origin) return;
    let target = fileOf(url.href, options);
    if (target && existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html');
    const hash = url.hash.slice(1);
    if (!target) problems.push(`${from}: ${href} (outside the site)`);
    else if (!existsSync(target)) problems.push(`${from}: ${href}`);
    else if (hash && target.endsWith('.html') && !(await read(target)).includes(`id="${hash}"`)) problems.push(`${from}: ${href} (no #${hash})`);
  };
  for (const [address, { file }] of pages) {
    for (const [, raw] of withoutCode(await read(file)).matchAll(/\s(?:href|src)="([^"]*)"/g)) {
      const href = raw.replace(/&amp;/g, '&');
      if (!/^(data|mailto|tel|javascript):/i.test(href)) await checkLink(name(file), href, address);
    }
  }
  const llms = join(dist, 'llms.txt');
  if (existsSync(llms)) {
    for (const [, href] of (await read(llms)).matchAll(/\]\(([^)\s]+)\)/g)) await checkLink('llms.txt', href, site);
  }
  return { problems, pages: pages.size };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../apps/landing/dist');
  const { problems, pages } = await checkSite({ dist, site: LANDING_SITE, base: LANDING_BASE });
  if (problems.length > 0) {
    console.error(`The site has ${problems.length} problems:\n${problems.join('\n')}`);
    process.exit(1);
  }
  console.log(`Site checked: ${pages} pages of the sitemap.`);
}
