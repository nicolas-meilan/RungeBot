import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext } from 'playwright-core';

const TYPES: Record<string, string> = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', webp: 'image/webp', woff2: 'font/woff2',
};
export const BATTLES_DIST = path.resolve(process.cwd(), 'apps/giveaways/dist');

/** Chrome of this computer (Edge on Windows without it), or the browser E2E_BROWSER points to. */
export const launchBrowser = async (args: string[] = []): Promise<Browser> => {
  for (const [folder, build] of [['apps/web/dist', 'build:web'], ['apps/overlay/dist', 'build:overlay'], ['apps/giveaways/dist', 'build:giveaways']] as const) {
    if (!existsSync(path.resolve(process.cwd(), folder, folder === 'apps/giveaways/dist' ? 'catalog.json' : 'index.html'))) throw new Error(`Run yarn ${build} first.`);
  }
  const options = { args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...args] };
  if (process.env.E2E_BROWSER) return chromium.launch({ ...options, executablePath: process.env.E2E_BROWSER });
  return chromium.launch({ ...options, channel: 'chrome' }).catch(() => chromium.launch({ ...options, channel: 'msedge' }));
};

/** The battles of rungebot.app, from this repository: nothing goes out to the website. */
export const serveBattles = (context: BrowserContext) => context.route('https://rungebot.app/**', (route) => {
  const { pathname } = new URL(route.request().url());
  const file = path.join(BATTLES_DIST, pathname.replace(/^\/giveaways/, ''), pathname.endsWith('/') ? 'index.html' : '');
  if (!file.startsWith(BATTLES_DIST) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ body: readFileSync(file), contentType: TYPES[path.extname(file).slice(1)], headers: { 'Access-Control-Allow-Origin': '*' } });
});
