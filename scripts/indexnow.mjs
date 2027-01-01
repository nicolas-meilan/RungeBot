// Tells the search engines of IndexNow (Bing, Yandex, Seznam, Naver...; Google does not take part) which pages of the
// published site are new, changed, or gone, so they visit them soon:
//   yarn indexnow --changes <file>        what site-changes.mjs found: waits for the deploy, then tells (landing.yml)
//   yarn indexnow nightbot-alternative    the pages whose address has one of those texts
//   yarn indexnow --all                   every page of the sitemap
// Run it after the site is published: it reads the live site, and each engine reads the key file from it. One engine
// passes what it is told to the others.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LANDING_BASE, LANDING_SITE } from '../apps/landing/site.mjs';
import { locations } from './site-pages.mjs';
import { readPublishedRecord } from './site-changes.mjs';

// Public by design: it only proves that whoever sends the pages can publish on the site (apps/landing/public/<key>.txt).
const KEY = '8be17faf2b40f77f6300d47cb0a0bc0e';
const ENDPOINT = 'https://api.indexnow.org/indexnow';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const root = `${LANDING_BASE.replace(/\/+$/, '')}/`;

const read = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
};

export const submit = async (urlList, { site = LANDING_SITE, attempts = 4, delay = 30_000, request = fetch } = {}) => {
  const keyLocation = new URL(`${root}${KEY}.txt`, site).href;
  const body = JSON.stringify({ host: new URL(site).host, key: KEY, keyLocation, urlList });
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await request(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body });
      if (!response.ok) throw new Error(`IndexNow answered ${response.status}: ${await response.text()}`);
      return response.status;
    } catch (error) {
      if (attempt >= attempts) throw error;
      await wait(delay);
    }
  }
};

/** The deploy is seen when the live site serves this build's record (its CDN keeps files for 10 minutes). */
const waitForDeploy = async (record, { attempts = 30, delay = 30_000 } = {}) => {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const live = await readPublishedRecord(LANDING_SITE, LANDING_BASE, { attempts: 1 }).catch(() => null);
    if (JSON.stringify(live) === JSON.stringify(record)) return;
    await wait(delay);
  }
  throw new Error('The published site is still not the one just built.');
};

const tellChanges = async (file) => {
  const { added, changed, removed, record } = JSON.parse(await readFile(file, 'utf8'));
  if (added.length + changed.length + removed.length === 0) {
    console.log('No page changed: nothing to tell.');
    return;
  }
  await waitForDeploy(record);
  const wrong = [];
  const answers = async (address, status) => {
    const response = await fetch(address, { method: 'HEAD', redirect: 'manual' });
    if (response.status !== status) wrong.push(`${address} answered ${response.status}, not ${status}`);
    return response.status === status;
  };
  const urlList = [];
  for (const address of [...added, ...changed]) if (await answers(address, 200)) urlList.push(address);
  for (const address of removed) if (await answers(address, 404)) urlList.push(address);
  if (urlList.length > 0) {
    console.log(`IndexNow took ${urlList.length} pages (${await submit(urlList)}):\n${urlList.join('\n')}`);
  }
  if (wrong.length > 0) throw new Error(`Not told:\n${wrong.join('\n')}`);
};

const tellMatches = async (args) => {
  const keyLocation = new URL(`${root}${KEY}.txt`, LANDING_SITE).href;
  if ((await read(keyLocation)).trim() !== KEY) throw new Error(`${keyLocation} does not hold the key`);
  const sitemaps = locations(await read(new URL(`${root}sitemap-index.xml`, LANDING_SITE)));
  const pages = (await Promise.all(sitemaps.map(read))).flatMap(locations);
  const urlList = args.includes('--all') ? pages : pages.filter((url) => args.some((text) => url.includes(text)));
  if (urlList.length === 0) throw new Error('No page of the sitemap matches.');
  console.log(`IndexNow took ${urlList.length} pages (${await submit(urlList)}):\n${urlList.join('\n')}`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: yarn indexnow --changes <file> | <text in the address>... | --all');
    process.exit(1);
  }
  await (args[0] === '--changes' ? tellChanges(args[1]) : tellMatches(args));
}
