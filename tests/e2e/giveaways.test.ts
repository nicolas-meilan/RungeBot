import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { http, HttpResponse } from 'msw';
import type { Browser } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { BATTLE_CATALOG_URL } from '@runge-bot/contracts/giveaway';
import type { RunningApplication } from '../../apps/server/src/index';
import { LEGAL_VERSION } from '../../apps/web/src/about/aboutInfo';
import { bootApp, createTestChannel, getBootedRepos, OWNER_USER_ID } from '../helpers/app';
import { BATTLES_DIST, launchBrowser, serveBattles } from '../helpers/browser';
import { chatUser, createFakeChat } from '../helpers/chat';
import { useMockNetwork } from '../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv } from '../helpers/server';

/*
 * A whole giveaway as people see it: the real server, the panel, the overlay, and the battles in a browser, with only Twitch
 * made up. Its clock and its rules are in tests/integration/services/giveawayStage.test.ts: here the fight is cut short.
 * E2E_SHOTS=<folder> saves a picture of each moment.
 */

const network = useMockNetwork();
let browser: Browser;
let application: RunningApplication | undefined;

beforeAll(async () => { browser = await launchBrowser(); });
afterAll(() => browser?.close());
afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../apps/server/src/runtime/botSupervisor');
});

const VARIANTS = [
  {
    name: 'on a phone, in Spanish', locale: 'es-AR', width: 360, height: 640, battle: 'kraken',
    texts: {
      onStream: 'El sorteo se está viendo en tu stream', next: 'Siguiente', finish: 'Terminar guía', open: 'Abrir la inscripción', people: '14 participantes', fight: '¡A pelear!', absent: 'No está, gana la calamidad', rematch: /^Revancha sin/, fresh: 'Nuevo sorteo',
      said: [/Escribe !boss para participar/, /Empieza la pelea/, /eres el último en pie/, /Gana la calamidad/, /El sacrificio de .+ no fue en vano/, /eres el último en pie/, /gana Teclado/],
    },
  },
  {
    name: 'on a computer, in English', locale: 'en-US', width: 1280, height: 800, battle: 'dragon',
    texts: {
      onStream: 'The giveaway is showing on your stream', next: 'Next', finish: 'Finish guide', open: 'Open the sign-up', people: '14 people joined', fight: 'Fight!', absent: 'They are not here, the boss wins', rematch: /^Rematch without/, fresh: 'New giveaway',
      said: [/Type !boss to join/, /The fight begins/, /you are the last one standing/, /The boss wins/, /The sacrifice of .+ was not in vain/, /you are the last one standing/, /wins Teclado/],
    },
  },
];

it.each(VARIANTS)('goes from the guide to the winner $name', async ({ locale, width, height, battle, texts }) => {
  const supervisor = createSupervisorMock();
  supervisor.say.mockResolvedValue(true);
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' }, botty: { user_id: '2002', login: 'botty' } });
  network.use(
    http.get(BATTLE_CATALOG_URL, () => HttpResponse.json(JSON.parse(readFileSync(path.join(BATTLES_DIST, 'catalog.json'), 'utf8')) as object)),
    http.get('https://api.twitch.tv/helix/users', () => HttpResponse.json({ data: [] })),
  );
  stubServerEnv();
  // The overlay connects to this server, not to the address of the test configuration.
  vi.stubEnv('BOT_EVENTS_URL', '');
  await bootApp();
  const { channels, giveaways, tokens, users } = getBootedRepos();
  await tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'streamer-a', refresh_token: 'streamer-r' });
  await tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'botty-a', refresh_token: 'botty-r' });
  const server = await startTestServer(supervisor);
  application = server.application;
  const { url } = server;
  const cookie = await panelLogin(url, 'streamer');
  for (const [name, body] of [['terms', { version: LEGAL_VERSION, shareStats: false }], ['username', { username: 'streamer' }]] as const) {
    expect((await request(url, `/api/session/${name}`, { method: 'PUT', body, cookie, headers: { Origin: url } })).status).toBeLessThan(300);
  }

  const obs = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const phone = width < 700;
  const panel = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone, locale });
  await Promise.all([serveBattles(obs), serveBattles(panel)]);
  const [cookieName, value] = cookie.split('=') as [string, string];
  await panel.addCookies([{ name: cookieName, value, url }]);
  const [overlay, page] = await Promise.all([obs.newPage(), panel.newPage()]);
  // Counts the frames each page asks for.
  for (const tab of [overlay, page]) await tab.addInitScript('{ const ask = window.requestAnimationFrame.bind(window); window.asked = 0; window.requestAnimationFrame = (draw) => { window.asked += 1; return ask(draw); }; }');
  const failures: string[] = [];
  for (const [where, tab] of [['overlay', overlay], ['panel', page]] as const) tab.on('pageerror', (error) => failures.push(`${where}: ${error.message}`));
  page.setDefaultTimeout(10_000);
  // Every toast that shows, even if it goes before the test looks.
  await page.addInitScript('window.toasts = []; new MutationObserver((changes) => { for (const { addedNodes } of changes) for (const node of addedNodes) { const toast = node.querySelector && (node.matches("[data-tone]") ? node : node.querySelector("[data-tone]")); if (toast) window.toasts.push(toast.textContent); } }).observe(document, { childList: true, subtree: true });');

  let shots = 0;
  /** Nothing goes past the side of the screen at any moment. */
  const look = async (moment: string) => {
    expect(await page.evaluate('document.documentElement.scrollWidth - window.innerWidth'), moment).toBeLessThanOrEqual(0);
    if (!process.env.E2E_SHOTS) return;
    const file = path.join(process.env.E2E_SHOTS, `${width}-${String(shots += 1).padStart(2, '0')}-${moment}`);
    mkdirSync(path.dirname(file), { recursive: true });
    await page.waitForTimeout(2500);
    await Promise.all([page.screenshot({ path: `${file}.png` }), overlay.screenshot({ path: `${file}-overlay.png` })]);
  };
  /** The chat hears each phase before the next one: a person is never as quick as this test. */
  const heard = async (count: number) => {
    await vi.waitFor(() => expect(supervisor.say).toHaveBeenCalledTimes(count), { timeout: 8000 });
    expect(supervisor.say.mock.calls.at(-1)![1]).toMatch(texts.said[count - 1]!);
  };
  const press = (name: string | RegExp) => page.getByRole('button', { name }).click();

  await overlay.goto(`${url.replace('127.0.0.1', 'localhost')}/overlay/${await channels.getOverlayToken(OWNER_USER_ID)}`);
  await page.goto(`${url}/channels/${(await users.getUserByTwitchId('1001'))!.publicId}/giveaways`);

  // The guide starts by itself, and every step is whole on the screen, with what it talks about, which its text does not cover.
  const guide = page.getByRole('dialog');
  const guided = ['battle', 'source', 'overlay', 'prize', 'command', 'who', 'cry', 'open'];
  for (let step = 1; step <= 8; step += 1) {
    const target = page.locator(`[data-first-create="giveaways-${guided[step - 1]}"]`);
    await guide.getByText(new RegExp(`${step} (?:de|of) 8`, 'i')).waitFor();
    await vi.waitFor(async () => {
      const [box, part] = [(await guide.boundingBox())!, (await target.boundingBox())!];
      for (const { x, y, width: wide, height: tall } of [box, part]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + wide).toBeLessThanOrEqual(width);
        expect(y + tall).toBeLessThanOrEqual(height);
      }
      const apart = box.x >= part.x + part.width || part.x >= box.x + box.width || box.y >= part.y + part.height || part.y >= box.y + box.height;
      expect(apart, `the text of step ${step} covers what it explains`).toBe(true);
    }, { timeout: 3000 });
    if (step === 1) {
      // Going through the battles moves the row, not what the guide points at.
      const before = [await guide.boundingBox(), await target.boundingBox()];
      for (let i = 0; i < 5; i += 1) await target.locator(':scope > button').last().click();
      await target.locator('[role=radio]').nth(5).and(page.locator('[aria-checked=true]')).waitFor();
      expect([await guide.boundingBox(), await target.boundingBox()]).toEqual(before);
    }
    await look(`guide-${step}`);
    await guide.getByRole('button', { name: step < 8 ? texts.next : texts.finish }).click();
  }

  await page.locator(`[role=radio] img[src*="/${battle}/"]`).click();
  await page.locator('#giveaway-prize').fill('Teclado');
  await page.locator('#giveaway-command').fill('!help');
  await press(texts.open);
  await page.locator('#giveaway-command-error').waitFor();
  await look('taken-command');
  await page.locator('#giveaway-command').fill('!boss');

  // The panel draws the preview at half the pace, and only while its window is in use.
  const battleIn = (tab: typeof page) => tab.frames().find((frame) => frame.url().startsWith('https://rungebot.app/giveaways/'));
  const framesIn2s = async (tab: typeof page) => {
    const count = () => battleIn(tab)!.evaluate<number>('window.asked');
    const before = await count();
    await tab.waitForTimeout(2000);
    return await count() - before;
  };
  const loseFocus = 'document.hasFocus = () => false; window.dispatchEvent(new Event("blur"))';
  // On a phone the page may be further down.
  await page.locator('.aspect-video').first().scrollIntoViewIfNeeded();
  await vi.waitFor(() => expect(battleIn(page)).toBeDefined());
  const previewFrames = await framesIn2s(page);
  expect(previewFrames).toBeGreaterThan(10);
  expect(previewFrames).toBeLessThan(70);
  await page.evaluate(loseFocus);
  await vi.waitFor(() => expect(battleIn(page)).toBeUndefined());
  await page.evaluate('delete document.hasFocus; window.dispatchEvent(new Event("focus"))');
  await vi.waitFor(() => expect(battleIn(page)).toBeDefined());
  await press(texts.open);
  await page.getByRole('button', { name: texts.fight }).waitFor();

  // The chat, through what the bot does with each message.
  const { handleGiveawayMessage } = await import('@runge-bot/core/services/giveaways/giveawayChat');
  const chat = createFakeChat();
  const channel = createTestChannel();
  const changed = () => supervisor.options.onChannelChange!(OWNER_USER_ID, 'giveaways');
  const write = async (twitchId: string, name: string, text: string) => {
    expect(await handleGiveawayMessage({ chat: chat.client, channel, user: chatUser({ id: twitchId, username: name.toLowerCase(), displayName: name }), text })).toBe(true);
    changed();
  };
  for (let i = 0; i < 14; i += 1) await write(`9${i}`, i === 13 ? 'ANameAsLongAsTwitchAllows' : `Viewer_${i}`, '!boss');
  await page.getByText(texts.people).waitFor();
  await overlay.locator('#battle').waitFor();
  await look('sign-up');

  // The overlay alone draws the battle of a giveaway that goes on: the panel keeps its picture.
  await page.getByText(texts.onStream).waitFor();
  expect(battleIn(page)).toBeUndefined();
  expect(new URL(battleIn(overlay)!.url()).search).toBe('');
  // The overlay never slows down or stops, whatever its window says.
  await Promise.all([overlay.evaluate(loseFocus), battleIn(overlay)!.evaluate(loseFocus)]);
  expect(await framesIn2s(overlay)).toBeGreaterThan(previewFrames * 1.2);

  const current = async () => (await giveaways.getCurrent(OWNER_USER_ID))!;
  const reachCry = async (heardBefore: number) => {
    await heard(heardBefore + 1);
    await look('fight');
    await giveaways.setPhase((await current()).id, ['fight'], 'cry', Date.now());
    changed();
    await page.getByRole('timer').waitFor();
    await heard(heardBefore + 2);
    await look('battle-cry');
  };
  await press(texts.fight);
  await reachCry(1);
  await press(texts.absent);
  await page.getByRole('button', { name: texts.rematch }).waitFor();
  await heard(4);
  await look('defeat');
  await press(texts.rematch);
  await reachCry(4);
  const { finalist } = await current();
  await write(finalist!.twitchId, finalist!.name, 'for glory!');
  await page.getByText('«for glory!»').waitFor();
  await look('victory');
  await heard(7);
  await press(texts.fresh);
  await page.locator('#giveaway-prize').waitFor();
  await look('previous');
  await page.getByText(finalist!.name).waitFor();

  // The page shows every change by itself: no toast says that something went well.
  expect(await page.evaluate('window.toasts')).toEqual([]);
  expect(failures).toEqual([]);
  await Promise.all([obs.close(), panel.close()]);
});
