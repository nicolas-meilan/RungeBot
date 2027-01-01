// Reads the built site (apps/landing/dist) as a search engine would: the pages of its sitemaps and the head of each one.
// Shared by check-site.mjs and site-changes.mjs. The HTML is the one this repository builds, so patterns are enough.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);

/** The file of the build that serves an address, or null when the address is not of the site. */
export const fileOf = (address, { dist, site, base }) => {
  const url = new URL(address, site);
  const root = `${base.replace(/\/+$/, '')}/`;
  if (url.origin !== new URL(site).origin || !`${url.pathname}/`.startsWith(root)) return null;
  const path = decodeURIComponent(url.pathname.slice(root.length));
  return join(dist, path === '' || path.endsWith('/') ? join(path, 'index.html') : path);
};

/** The sitemaps the index names, each with its file in the build. */
export const readSitemaps = async (options) => {
  const index = await readFile(join(options.dist, 'sitemap-index.xml'), 'utf8');
  return Promise.all(locations(index).map(async (address) => {
    const file = fileOf(address, options);
    if (!file) throw new Error(`The sitemap index names ${address}, which is not of the site.`);
    return { file, xml: await readFile(file, 'utf8') };
  }));
};

/** The markup without what is never read as text or as a tag of the page. */
export const withoutCode = (html) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '');

const attributesOf = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

export const headOf = (html) => {
  const markup = withoutCode(html);
  const tags = [...markup.matchAll(/<(?:link|meta)\b[^>]*>/g)].map(([tag]) => attributesOf(tag));
  const meta = (name) => tags.find((tag) => tag.name === name)?.content;
  return {
    title: /<title>([^<]*)<\/title>/.exec(markup)?.[1].trim(),
    description: meta('description')?.trim(),
    noindex: /\bnoindex\b/.test(meta('robots') ?? ''),
    redirect: /<meta\b[^>]*http-equiv="refresh"/.test(markup),
    canonicals: tags.filter((tag) => tag.rel === 'canonical').map((tag) => tag.href),
    alternates: Object.fromEntries(tags.filter((tag) => tag.rel === 'alternate' && tag.hreflang).map((tag) => [tag.hreflang, tag.href])),
  };
};
