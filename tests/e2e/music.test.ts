import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { RunningApplication } from '../../apps/server/src/index';
import { LEGAL_VERSION } from '../../apps/web/src/about/aboutInfo';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../helpers/app';
import { launchBrowser } from '../helpers/browser';
import { mockYouTube, videoId } from '../helpers/music';
import { useMockNetwork } from '../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv } from '../helpers/server';

/*
 * The music in RungeBot instead of the overlay, with the real server, panel, and overlay in a browser. YouTube's player is made
 * up: it keeps what it plays in the page, so the test can ask every open page whether it sounds. Never two at once.
 * E2E_SHOTS=<folder> saves a picture of each moment.
 */

const network = useMockNetwork();
let browser: Browser;
let application: RunningApplication | undefined;

beforeAll(async () => { browser = await launchBrowser(['--autoplay-policy=no-user-gesture-required']); });
afterAll(() => browser?.close());
afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../apps/server/src/runtime/botSupervisor');
});

const FAKE_YOUTUBE = `
  window.YT = { Player: class {
    constructor(node, { events }) {
      this.frame = document.createElement('div');
      this.frame.style.cssText = 'width:100%;height:100%;background:#246;color:#fff;display:grid;place-items:center;font:16px sans-serif';
      node.replaceWith(this.frame);
      this.events = events; this.at = 0;
      window.fakePlayer = this;
      setInterval(() => { if (this.playing) this.at += 0.1; }, 100);
      setTimeout(() => events.onReady());
    }
    start(playing) { this.playing = playing; this.frame.textContent = 'Video ' + this.id; if (playing) setTimeout(() => this.events.onStateChange({ data: 1 })); }
    loadVideoById({ videoId, startSeconds }) { this.id = videoId; this.at = startSeconds; this.from = startSeconds; this.start(true); }
    cueVideoById({ videoId, startSeconds }) { this.id = videoId; this.at = startSeconds; this.start(false); }
    playVideo() { this.start(true); }
    pauseVideo() { this.playing = false; }
    setVolume() {}
    getCurrentTime() { return this.at; }
    getDuration() { return 200; }
    getVideoData() { return { isLive: false }; }
    destroy() { this.playing = false; this.frame.remove(); window.fakePlayer = undefined; }
  } };
  window.onYouTubeIframeAPIReady();
`;

interface Playing { id: string; from: number; at: number }
/** What sounds in a page and in the pages inside it. */
const playingIn = async (page: Page): Promise<Playing[]> => {
  const found = await Promise.all(page.frames().map((frame) => frame.evaluate(() => {
    const { fakePlayer: player } = globalThis as unknown as { fakePlayer?: Playing & { playing: boolean } };
    return player?.playing ? { id: player.id, from: player.from, at: player.at } : null;
  }).catch(() => null)));
  return found.filter((playing) => playing !== null);
};

it('sounds in RungeBot or in the overlay, never in both', async () => {
  const supervisor = createSupervisorMock();
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' }, botty: { user_id: '2002', login: 'botty' } });
  mockYouTube(network);
  stubServerEnv();
  vi.stubEnv('BOT_EVENTS_URL', '');
  await bootApp();
  const repos = getBootedRepos();
  await repos.tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'streamer-a', refresh_token: 'streamer-r' });
  await repos.tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'botty-a', refresh_token: 'botty-r' });
  const server = await startTestServer(supervisor);
  application = server.application;
  const { url } = server;
  const cookie = await panelLogin(url, 'streamer');
  for (const [name, body] of [['terms', { version: LEGAL_VERSION, shareStats: false }], ['username', { username: 'streamer' }]] as const) {
    expect((await request(url, `/api/session/${name}`, { method: 'PUT', body, cookie, headers: { Origin: url } })).status).toBeLessThan(300);
  }
  const { publicId } = (await repos.users.getUserByTwitchId('1001'))!;
  const music = (part: string, method: 'POST' | 'PUT', body: object) => request(url, `/api/channels/${publicId}/music/${part}`, { method, body, cookie, headers: { Origin: url } });
  await music('settings', 'PUT', { enabled: true });
  for (const number of [1, 2, 3]) await music('queue', 'POST', { song: videoId(number) });
  await music('player', 'POST', { action: 'play' });

  const open = async (width: number, height: number): Promise<BrowserContext> => {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'es-AR' });
    await context.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_YOUTUBE }));
    return context;
  };
  const obs = await (await open(1280, 720)).newPage();
  await obs.goto(`${url}/overlay/${await repos.channels.getOverlayToken(OWNER_USER_ID)}`);
  const panelContext = await open(1360, 850);
  const [name, value] = cookie.split(';')[0]!.split('=');
  await panelContext.addCookies([{ name: name!, value: value!, url }]);
  await panelContext.addInitScript(`localStorage.setItem('runge_bot_manual_music_created:${publicId}', '1')`);
  let panel = await panelContext.newPage();

  let watching = true;
  let atOnce = 0;
  const watch = (async () => {
    while (watching) {
      const [there, here] = await Promise.all([playingIn(obs), playingIn(panel)]);
      atOnce = Math.max(atOnce, there.length + here.length);
      await new Promise((resolve) => { setTimeout(resolve, 60); });
    }
  })();
  const shot = async (file: string) => {
    if (!process.env.E2E_SHOTS) return;
    mkdirSync(process.env.E2E_SHOTS, { recursive: true });
    await panel.waitForTimeout(400);
    await panel.screenshot({ path: path.join(process.env.E2E_SHOTS, `music-${file}.png`) });
  };
  const sounds = (page: Page, number: number) => vi.waitFor(async () => {
    const [song] = await playingIn(page);
    expect(song?.id).toBe(videoId(number));
    return song!;
  }, { timeout: 10_000 });
  const silent = (page: Page) => vi.waitFor(async () => expect(await playingIn(page)).toEqual([]), { timeout: 10_000 });

  try {
    await panel.goto(`${url}/channels/${publicId}/music`);
    await sounds(obs, 1);
    const toggleOf = (page: Page) => page.getByRole('switch', { name: 'Escuchar en RungeBot' });
    const toggle = toggleOf(panel);
    await toggle.waitFor();
    await shot('1-off');
    // Its place in the row: the switch at the left, the volume at the right, on the same line.
    const [left, right] = [(await toggle.boundingBox())!, (await panel.getByRole('slider', { name: /Volumen/ }).boundingBox())!];
    expect(left.x).toBeLessThan(right.x);
    expect(Math.abs(left.y + left.height / 2 - right.y - right.height / 2)).toBeLessThan(2);

    await panel.waitForTimeout(5_500);
    await toggle.click();
    const here = await sounds(panel, 1);
    await silent(obs);
    expect(here.from).toBeGreaterThan(4);
    await shot('2-listening');

    // Another section: the same player goes on, small, and can be dragged and made larger.
    await panel.getByRole('link', { name: 'Comandos' }).click();
    const player = panel.getByRole('region', { name: 'Reproductor de música' });
    await player.getByRole('button', { name: 'Dejar de escuchar en RungeBot' }).waitFor();
    expect((await sounds(panel, 1)).from).toBe(here.from);
    const before = (await player.boundingBox())!;
    await panel.mouse.move(before.x + 60, before.y + 15);
    await panel.mouse.down();
    await panel.mouse.move(before.x - 240, before.y - 185, { steps: 5 });
    await panel.mouse.up();
    const after = (await player.boundingBox())!;
    expect([Math.round(before.x - after.x), Math.round(before.y - after.y)]).toEqual([300, 200]);
    await panel.mouse.move(after.x + after.width - 5, after.y + after.height - 5);
    await panel.mouse.down();
    await panel.mouse.move(after.x + after.width + 75, after.y + after.height + 5, { steps: 5 });
    await panel.mouse.up();
    expect(Math.round((await player.boundingBox())!.width - after.width)).toBe(80);
    await shot('3-other-section');

    // Songs go on there, and the page can be loaded again.
    await music('player', 'POST', { action: 'skip' });
    await sounds(panel, 2);
    await panel.reload();
    await sounds(panel, 2);
    await silent(obs);

    // Its page is closed: the music waits, paused, and the next one goes on with it.
    await panel.close();
    await vi.waitFor(async () => expect((await request(url, `/api/channels/${publicId}/music`, { cookie })).body).toMatchObject({ listening: true, settings: { paused: true } }), { timeout: 20_000 });
    panel = await panelContext.newPage();
    await panel.goto(`${url}/channels/${publicId}/music`);
    await panel.getByTitle('Reproductor de música').waitFor();
    await silent(panel);
    await silent(obs);
    expect(await panel.getByText('Está sonando en otra ventana de RungeBot.').count()).toBe(0);
    await panel.getByRole('button', { name: 'Reproducir', exact: true }).click();
    await sounds(panel, 2);
    await silent(obs);
    await panel.getByRole('link', { name: 'Comandos' }).click();

    // Off: back to the overlay.
    await panel.getByRole('button', { name: 'Dejar de escuchar en RungeBot' }).click();
    await sounds(obs, 2);
    await silent(panel);

    // On again, and the channel goes live: the stream has its music.
    await panel.getByRole('link', { name: 'Música' }).click();
    await toggleOf(panel).click();
    await sounds(panel, 2);
    const online = { running: true, online: true, paused: null };
    supervisor.getChannelStatus.mockReturnValue(online);
    supervisor.options.onStatusChange!(OWNER_USER_ID, online);
    await sounds(obs, 2);
    await silent(panel);
    await vi.waitFor(async () => expect(await toggleOf(panel).getAttribute('aria-checked')).toBe('false'), { timeout: 5_000 });
  } finally {
    watching = false;
    await watch;
  }
  expect(atOnce).toBe(1);
}, 90_000);
