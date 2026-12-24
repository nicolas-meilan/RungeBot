import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { MusicPlayerMessage } from '@runge-bot/contracts/music';
import type { RunningApplication } from '../../../apps/server/src/index';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { mockYouTube, videoId, videoLink } from '../../helpers/music';
import { useMockNetwork } from '../../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv, type TestRequest } from '../../helpers/server';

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
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' } });
  mockYouTube(network);
  stubServerEnv();
  await bootApp();
  base = `/api/channels/${(await getBootedRepos().users.getUserByTwitchId('1001'))!.publicId}/music`;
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
const state = async () => (await api()).body;
const turnOn = () => api('/settings', { method: 'PUT', body: { enabled: true } });
const add = (number: number) => api('/queue', { method: 'POST', body: { song: videoLink(number) } });

/** An overlay page as OBS opens it: what the server told it last, and a way to answer. */
const openOverlay = async (active = true, query = '') => {
  const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
  const socket = new WebSocket(`${url.replace('http', 'ws')}/events/${token}${query}`);
  overlays.push(socket);
  const received: MusicPlayerMessage[] = [];
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as MusicPlayerMessage;
    if (message.type === 'MUSIC_STATE') received.push(message);
  });
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  const send = (message: object) => socket.send(JSON.stringify(message));
  // The server registers the overlay a moment after it opens.
  await vi.waitFor(() => { send({ type: 'MUSIC_READY', active }); expect(received.length).toBeGreaterThan(0); }, { interval: 30 });
  const last = () => received.at(-1)!;
  const plays = (number: number | null) => vi.waitFor(() => expect(last().song?.trackId ?? null).toBe(number === null ? null : videoId(number)));
  return { socket, send, last, plays, received };
};

describe('the music of the panel', () => {
  it('starts off, with the commands of Nightbot', async () => {
    const body = await state();
    expect(body).toMatchObject({ settings: { enabled: false, videoVisible: true }, nameTaken: false, queue: [], playerConnected: false, providers: [{ id: 'youtube', hasKey: false }] });
    expect(body.commands.map(({ name }: { name: string }) => name)).toEqual([
      'request', 'current', 'next', 'list', 'playlist', 'skip', 'delete', 'promote', 'pause', 'play', 'volume', 'save',
    ]);
    expect(body.shortcuts).toEqual([{ name: 'sr', enabled: true, taken: false }, { name: 'currentsong', enabled: true, taken: false }]);
  });

  it('handles the queue and the playlist', async () => {
    await turnOn();
    const [, second, third] = [await add(1), await add(2), await add(3)];
    expect(second.body).toMatchObject({ provider: 'youtube', trackId: videoId(2), title: 'Song 2', requestedBy: 'streamer' });
    await expect(add(3)).resolves.toMatchObject({ status: 400, body: { message: '"Song 3" is already in the queue.' } });
    await expect(api(`/queue/${third.body.id}/promote`, { method: 'POST' })).resolves.toMatchObject({ status: 204 });
    await expect(api(`/queue/${second.body.id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    await expect(api(`/queue/${second.body.id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 400 });
    await expect(api('/player', { method: 'POST', body: { action: 'skip' } })).resolves.toMatchObject({ status: 204 });
    expect((await state()).queue).toMatchObject([{ title: 'Song 3' }]);

    const song = await api('/playlist', { method: 'POST', body: { song: videoLink(8) } });
    expect((await api('/playlist')).body).toEqual([song.body]);
    await expect(api(`/playlist/${song.body.id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    expect((await api('/playlist')).body).toEqual([]);
  });

  it('never sends the key back', async () => {
    await api('/providers/youtube/key', { method: 'PUT', body: { key: 'my-secret' } });
    const answer = await api();
    expect(answer.body.providers).toEqual([{ id: 'youtube', hasKey: true }]);
    expect(answer.text).not.toContain('my-secret');
    await expect(api('/providers/spotify/key', { method: 'PUT', body: { key: 'x' } })).resolves.toMatchObject({ status: 404 });
  });

  it('refuses what does not exist or does not fit', async () => {
    await expect(api('/commands/dance', { method: 'PUT', body: { enabled: true, allowedRoles: [] } })).resolves.toMatchObject({ status: 404 });
    await expect(api('/shortcuts/skip', { method: 'PUT', body: { enabled: true } })).resolves.toMatchObject({ status: 404 });
    await expect(api('/queue/abc', { method: 'DELETE' })).resolves.toMatchObject({ status: 400 });
    await expect(api('/player', { method: 'POST', body: { action: 'volume', volume: 200 } })).resolves.toMatchObject({ status: 400 });
    await expect(api('/settings', { method: 'PUT', body: { layout: { x: 0, y: 0, width: 100, height: 100 } } })).resolves.toMatchObject({
      status: 400, body: { message: 'The video must be at least 200 x 200.' },
    });
  });
});

describe('the overlay that plays', () => {
  it('receives every change and moves the queue on when a song ends', async () => {
    await turnOn();
    const overlay = await openOverlay();
    expect(overlay.last()).toMatchObject({ song: null, volume: 50, visible: true, paused: false });
    // With nothing to play it waits: it does not keep looking for a song.
    const told = overlay.received.length;
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    expect(overlay.received).toHaveLength(told);
    expect((await state()).playerConnected).toBe(true);
    await add(1);
    await add(2);
    await overlay.plays(1);
    await api('/player', { method: 'POST', body: { action: 'volume', volume: 30 } });
    await api('/player', { method: 'POST', body: { action: 'pause' } });
    await api('/settings', { method: 'PUT', body: { videoVisible: false, layout: { x: 10, y: 20, width: 300, height: 200 } } });
    await vi.waitFor(() => expect(overlay.last()).toMatchObject({ volume: 30, paused: true, visible: false, layout: { x: 10, y: 20, width: 300, height: 200 } }));
    const { id } = overlay.last().song!;
    overlay.send({ type: 'MUSIC_ENDED', id });
    await overlay.plays(2);
    // Said twice, it does not take the next song away.
    overlay.send({ type: 'MUSIC_ENDED', id });
    overlay.send({ type: 'nonsense' });
    overlay.send({ type: 'MUSIC_ENDED', id: overlay.last().song!.id });
    await overlay.plays(null);
    expect((await state()).queue).toEqual([]);
  });

  it('skips what cannot be played, is live, or is too long, and the bot says why', async () => {
    await turnOn();
    await api('/settings', { method: 'PUT', body: { maxDurationSeconds: 60 } });
    const overlay = await openOverlay();
    for (const number of [1, 2, 3, 4]) await add(number);
    await overlay.plays(1);
    overlay.send({ type: 'MUSIC_ERROR', id: overlay.last().song!.id, code: 150 });
    await overlay.plays(2);
    overlay.send({ type: 'MUSIC_STARTED', id: overlay.last().song!.id, duration: 0, live: true });
    await overlay.plays(3);
    overlay.send({ type: 'MUSIC_STARTED', id: overlay.last().song!.id, duration: 61, live: false });
    await overlay.plays(4);
    overlay.send({ type: 'MUSIC_STARTED', id: overlay.last().song!.id, duration: 60, live: false });
    await vi.waitFor(() => expect(supervisor.say.mock.calls.map(([, message]) => message)).toEqual([
      '"Song 1" was skipped: it cannot be played outside YouTube.', '"Song 2" was skipped: it is a live stream.', '"Song 3" was skipped: it is too long.',
    ]));
    await overlay.plays(4);
  });

  it('is only one, the one OBS shows, and another goes on from the same second', async () => {
    await turnOn();
    const first = await openOverlay();
    const second = await openOverlay(false);
    await add(1);
    await first.plays(1);
    expect(second.last().song).toBeNull();
    first.send({ type: 'MUSIC_PROGRESS', id: first.last().song!.id, seconds: 42 });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    second.send({ type: 'MUSIC_READY', active: true });
    first.send({ type: 'MUSIC_READY', active: false });
    await second.plays(1);
    await first.plays(null);
    expect(second.last().song).toMatchObject({ startSeconds: 42 });
    second.socket.close();
    await first.plays(1);
  });

  it('is the one of the music while it has its own source, and the alerts never reach it', async () => {
    await turnOn();
    const connections = async () => (await request(url, base.replace(/music$/, 'overlay/connections'), { cookie })).body;
    await expect(connections()).resolves.toEqual({ alerts: false, music: null });
    const alerts = await openOverlay();
    await add(1);
    await alerts.plays(1);
    alerts.send({ type: 'MUSIC_PROGRESS', id: alerts.last().song!.id, seconds: 30 });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    // Turned on without its source: nothing plays, and the panel can say which of the two is missing.
    await api('/settings', { method: 'PUT', body: { separateSource: true } });
    await alerts.plays(null);
    await expect(connections()).resolves.toEqual({ alerts: true, music: false });
    await expect(state()).resolves.toMatchObject({ playerConnected: false, overlayConnected: true });

    const music = await openOverlay(true, '?source=music');
    const heard: string[] = [];
    music.socket.on('message', (data) => heard.push((JSON.parse(String(data)) as { type: string }).type));
    const shown = vi.fn();
    alerts.socket.on('message', (data) => { if (String(data).includes('RUNGE_OVERLAY_PREVIEW')) shown(); });
    await music.plays(1);
    expect(music.last().song).toMatchObject({ startSeconds: 30 });
    await expect(connections()).resolves.toEqual({ alerts: true, music: true });
    await expect(state()).resolves.toMatchObject({ playerConnected: true, overlayConnected: true });
    await expect(request(url, base.replace(/music$/, 'overlay/preview'), {
      cookie, method: 'POST', body: { type: 'RUNGE_OVERLAY_PREVIEW', config: { width: 1920, height: 1080, triggers: [{ key: 'builtin:help', trigger: { sourceType: 'builtin', command: 'help' }, enabled: true, elements: [] }] }, event: { type: 'COMMAND_EXECUTED', key: null, value: { overlayTriggers: [], data: {}, response: '' } } },
    })).resolves.toMatchObject({ status: 204 });
    await vi.waitFor(() => expect(shown).toHaveBeenCalled());
    expect(heard).not.toContain('RUNGE_OVERLAY_PREVIEW');

    music.socket.close();
    await vi.waitFor(async () => expect((await state()).playerConnected).toBe(false));
    expect(alerts.last().song).toBeNull();
    // Off again, the overlay plays, even if the other source is still open.
    const forgotten = await openOverlay(true, '?source=music');
    await api('/settings', { method: 'PUT', body: { separateSource: false } });
    await alerts.plays(1);
    await forgotten.plays(null);
    await expect(connections()).resolves.toEqual({ alerts: true, music: null });
  });

  it('leaves its place when the browser does not let it play sound', async () => {
    await turnOn();
    const browser = await openOverlay();
    await add(1);
    await browser.plays(1);
    browser.send({ type: 'MUSIC_BLOCKED' });
    await browser.plays(null);
    expect((await state()).playerConnected).toBe(false);
    await (await openOverlay()).plays(1);
  });

  it('plays the playlist while nobody asks, and stops after several songs that fail', async () => {
    await api('/playlist', { method: 'POST', body: { song: videoLink(1) } });
    await turnOn();
    const overlay = await openOverlay();
    await overlay.plays(1);
    for (let turn = 0; turn < 5; turn += 1) {
      const { song } = overlay.last();
      overlay.send({ type: 'MUSIC_ERROR', id: song!.id, code: 150 });
      await vi.waitFor(() => expect(overlay.last().song?.id).not.toBe(song!.id));
    }
    expect(overlay.last().song).toBeNull();
    expect(supervisor.say).not.toHaveBeenCalled();
  });

  it('stops when the music is turned off, and keeps the queue', async () => {
    await turnOn();
    const overlay = await openOverlay();
    await add(1);
    await overlay.plays(1);
    await api('/settings', { method: 'PUT', body: { enabled: false } });
    await overlay.plays(null);
    expect((await state()).queue).toHaveLength(1);
  });
});
