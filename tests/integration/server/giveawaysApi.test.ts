import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import WebSocket from 'ws';
import type { BattleStage } from '@runge-bot/contracts/battle';
import { BATTLE_CATALOG_URL } from '@runge-bot/contracts/giveaway';
import type { MusicPlayerMessage } from '@runge-bot/contracts/music';
import type { RunningApplication } from '../../../apps/server/src/index';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { DRAGON, mockBattleCatalog } from '../../helpers/giveaways';
import { useMockNetwork } from '../../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv, type TestRequest } from '../../helpers/server';

/** The owner of the channel, whom every battle gets. */
const STREAMER = { name: 'streamer', avatar: 'https://static-cdn.jtvnw.net/1001-300x300.png' };

const network = useMockNetwork();
const supervisor = createSupervisorMock();
let application: RunningApplication | undefined;
let url: string;
let cookie: string;
let base: string;
const overlays: WebSocket[] = [];

beforeEach(async () => {
  vi.clearAllMocks();
  supervisor.say.mockResolvedValue(true);
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' }, botty: { user_id: '2002', login: 'botty' } });
  network.use(http.get('https://api.twitch.tv/helix/users', ({ request: asked }) => HttpResponse.json({
    data: new URL(asked.url).searchParams.getAll('id').map((id) => ({ id, profile_image_url: `https://static-cdn.jtvnw.net/${id}-300x300.png` })),
  })));
  stubServerEnv();
  await bootApp();
  await getBootedRepos().tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'streamer-a', refresh_token: 'streamer-r' });
  await getBootedRepos().tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'botty-a', refresh_token: 'botty-r' });
  base = `/api/channels/${(await getBootedRepos().users.getUserByTwitchId('1001'))!.publicId}/giveaways`;
  ({ application, url } = await startTestServer(supervisor));
  cookie = await panelLogin(url, 'streamer');
});

afterEach(async () => {
  overlays.splice(0).forEach((overlay) => overlay.terminate());
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

const api = (path = '', options: TestRequest = {}) => request(url, `${base}${path}`, { ...options, cookie });
const input = { prize: 'Key', command: '!join', allowedRoles: ['BASIC'], language: 'en', battleId: 'dragon', crySeconds: 45, durationSeconds: 60 };
const open = (changes: object = {}) => api('', { method: 'POST', body: { ...input, ...changes } });
const act = (action: string, more: object = {}) => api('/current', { method: 'POST', body: { action, ...more } });
const state = async () => (await api()).body;
/** What the bot does with the same database when people write. */
const join = async (count: number) => {
  const { giveaways } = getBootedRepos();
  const { id } = (await giveaways.getCurrent(OWNER_USER_ID))!;
  for (let i = 0; i < count; i += 1) await giveaways.addPerson(id, { twitchId: `9${i}`, name: `User${i}`, color: null }, Date.now());
};
const said = () => supervisor.say.mock.calls.map(([, message]) => message);

const openOverlay = async (query = '') => {
  const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
  const socket = new WebSocket(`${url.replace('http', 'ws')}/events/${token}${query}`);
  overlays.push(socket);
  const received: { type: string; stage?: BattleStage | null }[] = [];
  const music: MusicPlayerMessage[] = [];
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as { type: string };
    if (message.type.startsWith('GIVEAWAY')) received.push(message);
    else if (message.type === 'MUSIC_STATE') music.push(message as MusicPlayerMessage);
  });
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  return { socket, received, music, send: (message: object) => socket.send(JSON.stringify(message)), phase: () => received.at(-1)?.stage?.phase };
};
const openAlerts = async () => {
  const overlay = await openOverlay();
  await vi.waitFor(() => { overlay.send({ type: 'GIVEAWAY_READY' }); expect(overlay.received.length).toBeGreaterThan(0); }, { interval: 30 });
  return overlay;
};

describe('giveaways API', () => {
  it('gives the battles of the website, asked once, and says when they cannot be read', async () => {
    network.use(http.get(BATTLE_CATALOG_URL, () => HttpResponse.json({ nothing: true })));
    await expect(api('/battles')).resolves.toMatchObject({ body: { battles: [], failed: true } });
    const calls = mockBattleCatalog(network);
    await expect(api('/battles')).resolves.toMatchObject({ body: { battles: [DRAGON], failed: false } });
    await api('/battles');
    expect(calls.asked).toBe(1);
  });

  it('runs one from the sign-up to the winner, and the overlay and the chat follow it', async () => {
    mockBattleCatalog(network);
    const { discord } = getBootedRepos();
    const { id: winners } = await discord.addChannel(OWNER_USER_ID, 'winners', 'https://discord.com/api/webhooks/1/token');
    await discord.saveSettings(OWNER_USER_ID, { shareWinners: true, winnerChannelId: winners });
    const posted: string[] = [];
    network.use(
      http.get(DRAGON.thumbnail, () => new HttpResponse(null, { status: 404 })),
      http.post('https://discord.com/api/webhooks/1/token', async ({ request: sent }) => {
        posted.push(((await sent.json()) as { content: string }).content);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const overlay = await openAlerts();
    expect(overlay.received[0]).toEqual({ type: 'GIVEAWAY_STATE', stage: null });
    await expect(open()).resolves.toMatchObject({ status: 204 });
    await vi.waitFor(() => expect(said()).toEqual(['🎁 Giveaway: Key! Type !join to join.']));
    await vi.waitFor(() => expect(overlay.phase()).toBe('lobby'));

    await join(3);
    await act('close');
    await vi.waitFor(() => expect(overlay.received.at(-1)?.stage).toMatchObject({ phase: 'lobby', count: 3, url: DRAGON.url, streamer: STREAMER }), { timeout: 3000 });
    // Their faces come a moment later.
    await vi.waitFor(() => expect(overlay.received.at(-1)?.stage?.players[0]).toEqual({ name: 'User0', avatar: 'https://static-cdn.jtvnw.net/90-300x300.png' }), { timeout: 3000 });
    await expect(state()).resolves.toMatchObject({ overlayConnected: true, streamer: STREAMER, current: { phase: 'closed', count: 3, finalist: null, people: [{ name: 'User2' }, {}, {}] } });

    await expect(act('fight')).resolves.toMatchObject({ status: 204 });
    await vi.waitFor(() => expect(overlay.phase()).toBe('fight'), { timeout: 3000 });
    // Nobody is told who is left before it is over.
    await expect(state()).resolves.toMatchObject({ current: { phase: 'fight', finalist: null } });

    const { giveaways } = getBootedRepos();
    const { id, finalist } = (await giveaways.getCurrent(OWNER_USER_ID))!;
    await giveaways.setPhase(id, ['fight'], 'cry', Date.now());
    const crying = (await state()).current as { phase: string; finalist: object; secondsLeft: number };
    expect(crying).toMatchObject({ phase: 'cry', finalist: { name: finalist!.name } });
    expect(crying.secondsLeft).toBeGreaterThan(40);
    await act('win');
    await vi.waitFor(() => expect(overlay.phase()).toBe('won'), { timeout: 3000 });
    // The battle shows it first.
    expect(said().some((message) => message.includes('wins Key!'))).toBe(false);
    await vi.waitFor(() => expect(said().at(-1)).toBe(`🏆 @${finalist!.name} wins Key!`), { timeout: 7000 });
    // Without the picture of the battle, the message goes alone.
    await vi.waitFor(() => expect(posted).toEqual([`🏆 ${finalist!.name} won the giveaway of Key among 3 people!`]));

    await act('again', { prize: 'Another' });
    await expect(state()).resolves.toMatchObject({ current: { prize: 'Another', phase: 'open', count: 3 }, past: [{ prize: 'Key', winner: finalist!.name, people: 3 }] });
    await act('cancel');
    await vi.waitFor(() => expect(overlay.received.at(-1)?.stage).toBeNull(), { timeout: 3000 });
  }, 20_000);

  it('stops the music while the battle has its own, and only with an overlay that shows it', async () => {
    mockBattleCatalog(network);
    await getBootedRepos().music.saveSettings(OWNER_USER_ID, { enabled: true, paused: false });
    const overlay = await openAlerts();
    await vi.waitFor(() => { overlay.send({ type: 'MUSIC_READY', active: true }); expect(overlay.music.at(-1)?.paused).toBe(false); }, { interval: 30 });
    await open();
    await join(2);
    await act('fight');
    await vi.waitFor(() => expect(overlay.music.at(-1)?.paused).toBe(true), { timeout: 3000 });
    await act('cancel');
    await vi.waitFor(() => expect(overlay.music.at(-1)?.paused).toBe(false), { timeout: 3000 });
  });

  it('says why it cannot, with the messages of the core', async () => {
    mockBattleCatalog(network);
    await expect(open({ command: '!help' })).resolves.toMatchObject({ status: 400, body: { message: '!help is a command of the bot. Use another name to join.' } });
    await expect(open({ battleId: 'nothing' })).resolves.toMatchObject({ status: 400, body: { message: 'That battle is no longer available. Choose another.' } });
    await expect(act('fight')).resolves.toMatchObject({ status: 400, body: { message: 'There is no giveaway.' } });
    await expect(act('dance')).resolves.toMatchObject({ status: 400 });
    await expect(api('/current/people/x', { method: 'DELETE' })).resolves.toMatchObject({ status: 400 });
    await expect(request(url, base)).resolves.toMatchObject({ status: 401 });
  });

  it('tests a battle in the alerts, never over a real one nor in the source of the music', async () => {
    mockBattleCatalog(network);
    const overlay = await openAlerts();
    const music = await openOverlay('?source=music');
    music.send({ type: 'GIVEAWAY_READY' });
    await expect(api('/test', { method: 'POST', body: { battleId: 'dragon', language: 'es' } })).resolves.toMatchObject({ status: 204 });
    await vi.waitFor(() => expect(overlay.received.at(-1)).toEqual({ type: 'GIVEAWAY_TEST', url: DRAGON.url, lang: 'es', streamer: STREAMER }));
    expect(music.received).toEqual([]);
    await open();
    await expect(api('/test', { method: 'POST', body: { battleId: 'dragon', language: 'es' } })).resolves.toMatchObject({ status: 400 });
  });

  it('goes on only in the chat without a battle', async () => {
    await expect(open({ battleId: null })).resolves.toMatchObject({ status: 204 });
    await expect(state()).resolves.toMatchObject({ current: { battleId: null, stage: null } });
  });
});
