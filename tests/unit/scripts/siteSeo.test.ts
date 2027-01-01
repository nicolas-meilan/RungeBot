import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkSite } from '../../../scripts/check-site.mjs';
import { compareSite, contentHash, readPublishedRecord, withLastmod } from '../../../scripts/site-changes.mjs';

const SITE = 'https://example.test';
const EN = `${SITE}/`;
const ES = `${SITE}/es/`;

const page = (address: string, body: string, title = address) => [
  `<html><head><title>${title}</title><meta name="description" content="About ${title}" />`,
  `<link rel="canonical" href="${address}" />`,
  `<link rel="alternate" hreflang="en" href="${EN}" /><link rel="alternate" hreflang="es" href="${ES}" />`,
  `<link rel="alternate" hreflang="x-default" href="${EN}" /></head><body><main>${body}</main>`,
  '<footer>© 2026</footer></body></html>',
].join('');

describe('the check of the built site', () => {
  let dist: string;
  const build = async (files: Record<string, string>) => {
    dist = await mkdtemp(join(tmpdir(), 'site-'));
    const all = {
      'sitemap-index.xml': `<sitemapindex><sitemap><loc>${SITE}/sitemap-0.xml</loc></sitemap></sitemapindex>`,
      'sitemap-0.xml': `<urlset><url><loc>${EN}</loc></url><url><loc>${ES}</loc></url></urlset>`,
      'index.html': page(EN, '<h1 id="top">Hi</h1><a href="/es/#top">es</a>'),
      'es/index.html': page(ES, '<h1 id="top">Hola</h1>'),
      ...files,
    };
    for (const [path, content] of Object.entries(all)) {
      await mkdir(dirname(join(dist, path)), { recursive: true });
      await writeFile(join(dist, path), content);
    }
    return checkSite({ dist, site: SITE, base: '/' });
  };

  afterEach(() => rm(dist, { recursive: true, force: true }));

  it('passes a site in order, leaving out redirects and the overlay\'s pages', async () => {
    await expect(build({
      'docs/index.html': '<meta http-equiv="refresh" content="0; url=/" />',
      'alert/index.html': '<html></html>',
    })).resolves.toEqual({ problems: [], pages: 2 });
  });

  it('tells a repeated title, a broken link, and a page out of the sitemap', async () => {
    const { problems } = await build({
      'es/index.html': page(ES, '<h1 id="top">Hola</h1><a href="/nothing/">x</a><a href="/#gone">y</a>', EN),
      'lost/index.html': page(`${SITE}/lost/`, ''),
    });

    expect(problems).toEqual([
      `${ES}: same title as ${EN}`,
      `${ES}: same description as ${EN}`,
      'lost/index.html: a page that is not in the sitemap',
      'es/index.html: /nothing/',
      'es/index.html: /#gone (no #gone)',
    ]);
  });
});

describe('what changed on the site', () => {
  it('only counts what the page says', () => {
    const hash = contentHash(page(EN, '<h1>Hi</h1>'));

    expect(contentHash(page(EN, '<h1 class="b">Hi</h1><script>1</script>').replace('2026', '2027'))).toBe(hash);
    expect(contentHash(page(EN, '<h1>Hi there</h1>'))).not.toBe(hash);
    expect(contentHash(page(EN, '<h1>Hi</h1><a href="/new/"></a>'))).not.toBe(hash);
  });

  it('dates the new and changed pages and lists the removed ones', () => {
    const previous = { pages: { a: { hash: '1', lastmod: '2026-01-01' }, b: { hash: '2' }, gone: { hash: '3' } } };

    expect(compareSite(previous, { a: '1', b: 'other', c: '4' }, '2027-02-03')).toEqual({
      record: { pages: { a: { hash: '1', lastmod: '2026-01-01' }, b: { hash: 'other', lastmod: '2027-02-03' }, c: { hash: '4', lastmod: '2027-02-03' } } },
      added: ['c'],
      changed: ['b'],
      removed: ['gone'],
    });
  });

  it('only writes the record the first time', () => {
    expect(compareSite(null, { a: '1' }, '2027-02-03')).toEqual({ record: { pages: { a: { hash: '1' } } }, added: [], changed: [], removed: [] });
  });

  it('keeps in the sitemap the later of the two dates', () => {
    const xml = '<url><loc>a</loc><lastmod>2026-12-31</lastmod></url><url><loc>b</loc></url><url><loc>c</loc></url>';

    expect(withLastmod(xml, { pages: { a: { hash: '1', lastmod: '2026-01-01' }, b: { hash: '2', lastmod: '2027-02-03' } } }))
      .toBe('<url><loc>a</loc><lastmod>2026-12-31</lastmod></url><url><loc>b</loc><lastmod>2027-02-03</lastmod></url><url><loc>c</loc></url>');
  });

  it('stops when the published record cannot be read, and starts one when there is none', async () => {
    const answer = (status: number) => vi.fn(async () => new Response('', { status }));

    await expect(readPublishedRecord(SITE, '/', { delay: 0, request: answer(404) })).resolves.toBeNull();
    await expect(readPublishedRecord(SITE, '/', { delay: 0, request: answer(503) })).rejects.toThrow('503');
  });
});
