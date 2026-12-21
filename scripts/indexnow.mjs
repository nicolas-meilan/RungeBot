// Tells the search engines of IndexNow (Bing, Yandex, Seznam, Naver...; Google does not take part) which pages of the
// published site are new or changed, so they visit them soon:
//   yarn indexnow nightbot-alternative best-twitch-bots   the pages whose address has one of those texts
//   yarn indexnow --all                                   every page of the sitemap
// Run it after the site is published: it reads the live sitemap, and each engine reads the key file from the site.
import { LANDING_SITE } from '../apps/landing/site.mjs';

// Public by design: it only proves that whoever sends the pages can publish on the site (apps/landing/public/<key>.txt).
const KEY = '8be17faf2b40f77f6300d47cb0a0bc0e';

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('Usage: yarn indexnow <text in the address>... | --all');
  process.exit(1);
}

const read = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
};
const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);

const keyLocation = new URL(`/${KEY}.txt`, LANDING_SITE).href;
if ((await read(keyLocation)).trim() !== KEY) throw new Error(`${keyLocation} does not hold the key`);

const sitemaps = locations(await read(new URL('/sitemap-index.xml', LANDING_SITE)));
const pages = (await Promise.all(sitemaps.map(read))).flatMap(locations);
const urlList = args.includes('--all') ? pages : pages.filter((url) => args.some((text) => url.includes(text)));
if (urlList.length === 0) throw new Error('No page of the sitemap matches.');

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: new URL(LANDING_SITE).host, key: KEY, keyLocation, urlList }),
});
if (!response.ok) throw new Error(`IndexNow answered ${response.status}: ${await response.text()}`);
console.log(`IndexNow took ${urlList.length} pages (${response.status}):\n${urlList.join('\n')}`);
