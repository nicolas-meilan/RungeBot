/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/* global document, FrameRequestCallback, Image, window */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { RunningApplication } from '../../apps/server/src/index';
import { LEGAL_VERSION } from '../../apps/web/src/about/aboutInfo';
import type { DocsLanguage } from '../../apps/web/src/docs/model';
import { en } from '../../apps/web/src/i18n/en';
import { es } from '../../apps/web/src/i18n/es';
import { bootApp, getBootedRepos, getBootedServices, OWNER_USER_ID } from '../helpers/app';
import { launchBrowser, serveBattles } from '../helpers/browser';
import { videoId } from '../helpers/music';
import { useMockNetwork } from '../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv } from '../helpers/server';
import { BASE_ALERT_EVENTS } from '../../apps/web/src/content/overlay/baseAlerts';

/*
 * `yarn docs:pictures` takes the pictures of the guide again, in both languages, over the real server and pages with a made-up
 * channel. Nothing goes out to the internet. The jobs that publish the site and build the app run it, so the pictures are never
 * old; CI runs it too, and fails when what a picture shows is no longer there.
 */

const ASSETS = path.resolve(process.cwd(), 'apps/web/public/docs/assets');
const TEXTS = { en, es };
const PEOPLE = ['Lunita', 'Kiara', 'Bruno', 'Tincho'];
/** The first ones are asked for by people; the rest are in the playlist. */
const SONGS: Record<DocsLanguage, [title: string, artist: string][]> = {
  es: [['Noche de verano', 'Luna Costa'], ['Camino al sur', 'Los del Faro'], ['Luces de neón', 'Mirador 8'], ['Domingo en casa', 'Vera y Tomás'], ['El último tren', 'Andén Cero'], ['Playa sin gente', 'Coral'], ['Café con lluvia', 'Nina Paz']],
  en: [['Summer Night', 'Luna Coast'], ['Road South', 'The Lighthouse'], ['Neon Lights', 'Lookout 8'], ['Sunday at Home', 'Vera & Tom'], ['The Last Train', 'Platform Zero'], ['Empty Beach', 'Coral'], ['Coffee and Rain', 'Nina Peace']],
};

const network = useMockNetwork();
let browser: Browser;
let studio: Page;

beforeAll(async () => {
  // A page of another site inside the panel keeps the scale of the screenshot only in the same process.
  browser = await launchBrowser(['--disable-features=IsolateOrigins,site-per-process', '--disable-site-isolation-trials']);
  studio = await browser.newPage();
});
afterAll(() => browser?.close());

interface Clip { x: number; y: number; width: number; height: number }

/** Cuts the picture out of a screenshot and writes it at that width. */
const save = async (name: string, language: DocsLanguage, shot: Buffer, clip: Clip, width: number) => {
  const file = `${name}${language === 'en' ? '-en' : ''}.webp`;
  const { url, colors } = await studio.evaluate(async ({ shot, clip, width }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${shot}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.round(width * clip.height / clip.width);
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, clip.x, clip.y, clip.width, clip.height, 0, 0, canvas.width, canvas.height);
    const pixels = new Uint32Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
    return { url: canvas.toDataURL('image/webp', 0.82), colors: new Set(pixels).size };
  }, { shot: shot.toString('base64'), clip, width });
  expect(colors, `${file} is empty`).toBeGreaterThan(200);
  writeFileSync(path.join(ASSETS, file), Buffer.from(url.split(',')[1]!, 'base64'));
};

/** The part of the page that an element takes, in the pixels of a screenshot at that scale. */
const shootElement = async (page: Page, selector: ReturnType<Page['locator']>, scale: number) => {
  const box = (await selector.boundingBox())!;
  return { shot: await page.screenshot(), clip: { x: box.x * scale, y: box.y * scale, width: box.width * scale, height: box.height * scale } };
};

/** The same luck every time and a clock that only moves with `advance`, so a battle is always the same one. */
const steady = (page: Page) => page.addInitScript(() => {
  let seed = 7;
  Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let now = 0;
  let waiting: FrameRequestCallback[] = [];
  performance.now = () => now;
  window.requestAnimationFrame = (callback) => waiting.push(callback);
  Object.assign(window, { advance: (seconds: number) => {
    for (let frame = 0; frame < seconds * 60; frame += 1) {
      now += 1000 / 60;
      const callbacks = waiting;
      waiting = [];
      for (const callback of callbacks) callback(now);
    }
  } });
});

const serveSite = async (context: BrowserContext) => {
  await serveBattles(context);
  // As scripts/join-site.mjs puts them in the site.
  await context.route(/^https:\/\/rungebot\.app\/(?:alert|clipviewer)\//, (route) => {
    const { pathname } = new URL(route.request().url());
    return route.fulfill({ path: path.join(process.cwd(), 'apps/alerts', pathname, pathname.endsWith('/') ? 'index.html' : '') });
  });
  await context.route('https://www.youtube.com/**', (route) => route.abort());
};

it.each(['es', 'en'] as const)('takes the panel (%s)', async (language) => {
  const text = TEXTS[language];
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' }, botty: { user_id: '2002', login: 'botty' } });
  stubServerEnv();
  vi.stubEnv('BOT_EVENTS_URL', '');
  await bootApp();
  const { tokens } = getBootedRepos();
  for (const [user_id, login] of [['1001', 'streamer'], ['2002', 'botty']] as const) {
    await tokens.saveAccountTokens({ user_id, login }, { access_token: `${login}-a`, refresh_token: `${login}-r` });
  }
  const server = await startTestServer(createSupervisorMock());
  const application: RunningApplication = server.application;
  const context = await browser.newContext({ viewport: { width: 1280, height: 620 }, deviceScaleFactor: 2, locale: language === 'es' ? 'es-AR' : 'en-US', colorScheme: 'dark' });
  try {
    const { music } = getBootedServices();
    await music.saveSettings(OWNER_USER_ID, { enabled: true });
    const songs = getBootedRepos().music;
    for (const [index, [title, artist]] of SONGS[language].entries()) {
      const song = { provider: 'youtube' as const, trackId: videoId(index), title, artist };
      const name = PEOPLE[index];
      if (name) await songs.addToQueue(OWNER_USER_ID, song, { twitchId: `9${index}`, name }, {});
      else await songs.addToPlaylist(OWNER_USER_ID, song);
    }

    const cookie = await panelLogin(server.url, 'streamer');
    for (const [name, body] of [['terms', { version: LEGAL_VERSION, shareStats: false }], ['username', { username: 'streamer' }]] as const) {
      expect((await request(server.url, `/api/session/${name}`, { method: 'PUT', body, cookie, headers: { Origin: server.url } })).status).toBeLessThan(300);
    }
    // The panel's preview needs the overlay on its own origin, and the overlay's address says localhost.
    const url = application.url!;
    const [name, value] = cookie.split('=') as [string, string];
    await context.addCookies([{ name, value, url }]);
    await serveSite(context);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url);
    await page.waitForURL(/channels\/./);
    const channel = page.url().replace(/\/$/, '');

    await page.goto(`${channel}/commands/new`);
    await page.getByRole('button', { name: text.twitchPresets.open }).click();
    const presets = page.getByRole('dialog');
    await presets.getByText(text.twitchPresets.groups.info, { exact: true }).click();
    await presets.getByText('!followage', { exact: true }).waitFor();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    const dialog = await shootElement(page, presets, 2);
    // Without the rounded border, nor the row that the dialog cuts at the bottom.
    const { x, y, width, height } = dialog.clip;
    await save('command-presets', language, dialog.shot, { x: x + 4, y: y + 4, width: width - 8, height: height - 60 }, 1200);

    const overlay = await context.newPage();
    const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
    await overlay.goto(`${url}/overlay/${token}`);
    await page.bringToFront();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${channel}/music`);
    await page.getByText(SONGS[language][0]![0]).first().waitFor();
    await page.getByText(text.overlay.connection.on).first().waitFor();
    const main = await shootElement(page, page.locator('main').first(), 2);
    await save('music-panel', language, main.shot, { ...main.clip, height: main.clip.width * 0.692 }, 1400);
    await overlay.close();

    await page.setViewportSize({ width: 1280, height: 1300 });
    await page.goto(`${channel}/overlay`);
    await page.getByRole('button', { name: text.firstCreateGuides.skip }).click();
    await page.getByRole('button', { name: text.overlay.baseAlerts.title }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: text.overlay.baseAlerts.add_other.replace('{{count}}', String(BASE_ALERT_EVENTS.length)) }).click();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await page.getByText(text.events.labels.onfollow.label, { exact: true }).first().click();
    await page.getByRole('tab', { name: text.overlay.previewTitle, exact: true }).click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: text.overlay.previewTrigger }).click();
    // The whole message is written by then, and nothing moves in the way of the text.
    await page.waitForTimeout(4000);
    const canvas = await shootElement(page, page.locator('section', { has: page.getByRole('tab', { name: text.overlay.previewTitle, exact: true }) }).last(), 2);
    await save('alert-preview', language, canvas.shot, canvas.clip, 1200);
  } finally {
    await context.close();
    await application.stop();
    vi.doUnmock('../../apps/server/src/runtime/botSupervisor');
  }
});

it.each([
  ['giveaway-fight', 'dragon', 12], ['giveaway-battle-cry', 'kraken', 14],
] as const)('takes %s', async (name, battle, seconds) => {
  for (const language of ['es', 'en'] as const) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    try {
      await serveBattles(context);
      const page = await context.newPage();
      await steady(page);
      if (name === 'giveaway-fight') await page.goto(`https://rungebot.app/giveaways/${battle}/index.html?demo=24&lang=${language}&volume=0`);
      else {
        // Only whoever opens a battle, as the overlay does, can ask for the final cry.
        await context.route('https://rungebot.app/demo.js', (route) => route.fulfill({ path: path.resolve(process.cwd(), 'apps/giveaways/engine/demo.js') }));
        await context.route('https://rungebot.app/overlay.html', (route) => route.fulfill({ contentType: 'text/html', body: `<body style="margin:0">
          <script type="module">
            import { demoPlayers } from '/demo.js';
            const frame = document.createElement('iframe');
            frame.style.cssText = 'border:0;width:100vw;height:100vh;display:block';
            addEventListener('message', ({ data }) => {
              if (data?.type === 'RUNGE_BATTLE_READY') frame.contentWindow.postMessage({ type: 'RUNGE_BATTLE', phase: 'fight', lang: '${language}', title: '', players: demoPlayers(24), seconds: 10, cry: 45, volume: 0 }, '*');
            });
            frame.src = '/giveaways/${battle}/index.html';
            document.body.append(frame);
          </script>` }));
        await page.goto('https://rungebot.app/overlay.html');
      }
      // The font, the avatars, and the first message.
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(500);
      await page.frames().at(-1)!.evaluate(`advance(${seconds})`);
      await save(name, language, await page.screenshot(), { x: 0, y: 0, width: 1280, height: 720 }, 1280);
    } finally {
      await context.close();
    }
  }
});
