// Which pages of the site are new, changed, or gone, compared with the published one, and since when each is as it is.
// The site publishes that record itself (/pages.json: a hash of what each page says and the day it last changed), so
// nothing is kept anywhere else. Run it after `yarn build:site`:
//   yarn site:changes --dry-run          only lists the changes
//   yarn site:changes --out <file>       also writes pages.json and the sitemaps' <lastmod> into the build, and the
//                                        changes into <file>, for `yarn indexnow --changes <file>` after the deploy
// The first time there is no record: it is only written, without dates and without telling anybody.
import { createHash } from 'node:crypto';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { LANDING_BASE, LANDING_SITE } from '../apps/landing/site.mjs';
import { fileOf, headOf, locations, readSitemaps, withoutCode } from './site-pages.mjs';

export const RECORD_FILE = 'pages.json';

/**
 * A hash of what a page says: its title, its description, and the text and links of its content (<main> or <article>).
 * The header, the footer (it has the year), and the names of built files are left out: they change without the page.
 */
export const contentHash = (html) => {
  const markup = withoutCode(html).replace(/<svg\b[\s\S]*?<\/svg>/g, '');
  const content = /<(main|article)\b[\s\S]*<\/\1>/.exec(markup)?.[0] ?? markup;
  const links = [...content.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map(([, href]) => href)
    .filter((href) => !/(_astro|assets)\//.test(href));
  const text = content.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const { title, description } = headOf(html);
  return createHash('sha256').update(JSON.stringify([title, description, text, links])).digest('hex').slice(0, 16);
};

/** The new record and what differs from the previous one (null: there was none). */
export const compareSite = (previous, hashes, today) => {
  const pages = {};
  const added = [];
  const changed = [];
  for (const [address, hash] of Object.entries(hashes).sort(([a], [b]) => a.localeCompare(b))) {
    const before = previous?.pages[address];
    let lastmod = before?.lastmod;
    if (previous && before?.hash !== hash) {
      (before ? changed : added).push(address);
      lastmod = today;
    }
    pages[address] = { hash, ...(lastmod && { lastmod }) };
  }
  const removed = Object.keys(previous?.pages ?? {}).filter((address) => !(address in hashes)).sort();
  return { record: { pages }, added, changed, removed };
};

/** The sitemap with each page's day of its last change; a later date it already had (a comparison checked again) stays. */
export const withLastmod = (xml, record) => xml.replace(/<url>[\s\S]*?<\/url>/g, (entry) => {
  const [address] = locations(entry);
  const current = /<lastmod>([^<]*)<\/lastmod>/.exec(entry)?.[1];
  const [latest] = [current, record.pages[address]?.lastmod].filter(Boolean).sort().reverse();
  if (!latest) return entry;
  return entry.replace(/<lastmod>[^<]*<\/lastmod>/, '').replace('</loc>', `</loc><lastmod>${latest}</lastmod>`);
});

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * The record of the published site, or null when it has none yet. Any other failure stops the publication: going on
 * would publish a new record and lose the dates of every page.
 */
export const readPublishedRecord = async (site, base, { attempts = 4, delay = 5000, request = fetch } = {}) => {
  const address = new URL(`${base.replace(/\/+$/, '')}/${RECORD_FILE}?t=${Date.now()}`, site);
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await request(address, { signal: AbortSignal.timeout(20_000) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${address} answered ${response.status}`);
      const record = await response.json();
      if (!record?.pages) throw new Error(`${address} is not a record of pages`);
      return record;
    } catch (error) {
      if (attempt >= attempts) throw error;
      await wait(delay);
    }
  }
};

const summaryOf = ({ added, changed, removed }, first) => {
  if (first) return '### Pages of the site\n\nThe site has no record yet: it starts now, and nobody is told.\n';
  const groups = [['New', added], ['Changed', changed], ['Removed', removed]];
  const lists = groups.filter(([, list]) => list.length > 0)
    .map(([label, list]) => `**${label} (${list.length})**\n\n${list.map((address) => `- ${address}`).join('\n')}\n`);
  return `### Pages of the site\n\n${lists.join('\n') || 'No page changed.'}\n`;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, out: { type: 'string' } } });
  if (!values['dry-run'] && !values.out) {
    console.error('Usage: yarn site:changes --dry-run | --out <file>');
    process.exit(1);
  }
  const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../apps/landing/dist');
  const options = { dist, site: LANDING_SITE, base: LANDING_BASE };
  const sitemaps = await readSitemaps(options);
  const hashes = {};
  for (const address of sitemaps.flatMap(({ xml }) => locations(xml))) {
    hashes[address] = contentHash(await readFile(fileOf(address, options), 'utf8'));
  }
  const previous = await readPublishedRecord(LANDING_SITE, LANDING_BASE);
  const { record, ...changes } = compareSite(previous, hashes, new Date().toISOString().slice(0, 10));
  const summary = summaryOf(changes, !previous);
  console.log(summary);
  if (values.out) {
    await writeFile(join(dist, RECORD_FILE), JSON.stringify(record));
    for (const { file, xml } of sitemaps) await writeFile(file, withLastmod(xml, record));
    await writeFile(resolve(values.out), JSON.stringify({ ...changes, record }));
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  }
}
