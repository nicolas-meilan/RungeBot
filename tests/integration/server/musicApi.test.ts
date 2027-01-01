import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import WebSocket from 'ws';
import type { MusicPlayerMessage } from '@runge-bot/contracts/music';
import type { RunningApplication } from '../../../apps/server/src/index';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { mockYouTube, playlistPage, videoId, videoLink, mockSpotify, spotifyId, spotifyPlaylist, searchResults } from '../../helpers/music';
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

  it('reads the playlist itself when the panel could not', async () => {
    network.use(http.post('https://www.youtube.com/youtubei/v1/browse', () => HttpResponse.json(playlistPage([videoId(1), videoId(2)]))));
    const imported = await api('/playlist/import', { method: 'POST', body: { provider: 'youtube', playlistId: 'PLmine' } });
    expect(imported).toMatchObject({ status: 200, body: { added: 2, repeated: 0, unplayable: 0, noRoom: 0, failed: 0 } });
    await expect(api('/playlist/import', { method: 'POST', body: { provider: 'youtube', playlistId: 'https://evil.test' } })).resolves.toMatchObject({ status: 400 });
  });

  it('imports a playlist of Spotify by its ID, and says what is wrong', async () => {
    mockSpotify(network, { [spotifyId(1)]: spotifyPlaylist([{ title: 'Song 1', artists: 'Artist' }, { title: 'Nowhere', artists: 'Artist' }]) });
    network.use(http.post('https://www.youtube.com/youtubei/v1/search', () => HttpResponse.json(searchResults([{ id: videoId(1), title: 'Song 1', channel: 'Artist' }]))));
    const send = (spotifyPlaylistId: string) => api('/playlist/import', { method: 'POST', body: { spotifyPlaylistId } });
    await expect(send(spotifyId(1))).resolves.toMatchObject({ status: 200, body: { added: 1, repeated: 0, unplayable: 1, noRoom: 0, failed: 0 } });
    await expect(send(spotifyId(2))).resolves.toMatchObject({ status: 400, body: { message: 'That Spotify playlist is private or does not exist.' } });
    await expect(send('https://evil.test')).resolves.toMatchObject({ status: 400 });
  });

  it('imports a playlist and empties each list', async () => {
    const imported = await api('/playlist/import', { method: 'POST', body: { provider: 'youtube', trackIds: [videoId(1), videoId(2)] } });
    expect(imported).toMatchObject({ status: 200, body: { added: 2, repeated: 0, unplayable: 0, noRoom: 0, failed: 0 } });
    expect((await api('/playlist')).body).toHaveLength(2);
    await expect(api('/playlist/import', { method: 'POST', body: { provider: 'youtube', trackIds: [] } })).resolves.toMatchObject({ status: 400 });
    await expect(api('/playlist', { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    expect((await api('/playlist')).body).toEqual([]);
    await turnOn();
    await add(1);
    await add(2);
    await expect(api('/queue', { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    expect((await state()).queue).toMatchObject([{ title: 'Song 1' }]);
  });

  it('keeps the key in the server: neither the overlay, nor the panel, nor the export, nor the logs have it', async () => {
    const key = 'AIza-my-secret-key';
    await turnOn();
    await api('/settings', { method: 'PUT', body: { separateSource: true } });
    const seen: string[] = [];
    const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
    for (const query of ['', '?source=music']) {
      const { socket } = await openOverlay(true, query);
      socket.on('message', (data) => seen.push(String(data)));
      seen.push((await request(url, `/overlay/${token}${query}`)).text);
    }
    let answer = 200;
    network.use(http.get('https://www.googleapis.com/youtube/v3/search', ({ request: asked }) => {
      expect(asked.url).not.toContain(key);
      expect(asked.headers.get('x-goog-api-key')).toBe(key);
      return HttpResponse.json(answer === 200 ? { items: [{ id: { videoId: videoId(9) } }] } : { error: { message: `API key not valid: ${key}` } }, { status: answer });
    }));
    seen.push((await api('/providers/youtube/key', { method: 'PUT', body: { key } })).text);
    seen.push((await api('/queue', { method: 'POST', body: { song: 'the ninth song' } })).text);
    answer = 400;
    // Without the key's search it goes on as YouTube's page, which never gets the key.
    network.use(http.post('https://www.youtube.com/youtubei/v1/search', async ({ request: asked }) => {
      seen.push(JSON.stringify([...asked.headers]), await asked.text());
      return new HttpResponse(null, { status: 403 });
    }));
    const refused = await api('/queue', { method: 'POST', body: { song: 'another song' } });
    expect(refused.status).toBe(400);
    seen.push(refused.text, (await api()).text, (await request(url, `/overlay/${token}/config`)).text);
    seen.push((await request(url, `${base.replace('/music', '')}/export`, { cookie })).text);
    await vi.waitFor(() => expect(seen.join()).toContain(videoId(9)));
    const { default: logger } = await import('@runge-bot/core/utils/logger') as unknown as { default: Record<string, { mock?: { calls: unknown[] } }> };
    seen.push(JSON.stringify(Object.values(logger).map((method) => method.mock?.calls)));
    expect(seen.join()).not.toContain(key);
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

  it('goes on from the same second when OBS closes the only source with its scene and opens it again', async () => {
    await turnOn();
    const overlay = await openOverlay();
    await add(1);
    await add(2);
    await overlay.plays(1);
    overlay.send({ type: 'MUSIC_PROGRESS', id: overlay.last().song!.id, seconds: 42 });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    overlay.socket.close();
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    const again = await openOverlay();
    await again.plays(1);
    expect(again.last().song).toMatchObject({ startSeconds: 42 });

    again.socket.close();
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    await api('/player', { method: 'POST', body: { action: 'skip' } });
    const later = await openOverlay();
    await later.plays(2);
    expect(later.last().song).toMatchObject({ startSeconds: 0 });
  });

  it('is the one of the music while it has its own source, and the alerts never reach it', async () => {
    await turnOn();
    const connections = async () => (await request(url, base.replace(/music$/, 'overlay/connections'), { cookie })).body;
    await expect(connections()).resolves.toEqual({ alerts: false, music: null, used: false });
    const alerts = await openOverlay();
    await add(1);
    await alerts.plays(1);
    alerts.send({ type: 'MUSIC_PROGRESS', id: alerts.last().song!.id, seconds: 30 });
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    // Turned on without its source: nothing plays, and the panel can say which of the two is missing.
    await api('/settings', { method: 'PUT', body: { separateSource: true } });
    await alerts.plays(null);
    await expect(connections()).resolves.toEqual({ alerts: true, music: false, used: true });
    await expect(state()).resolves.toMatchObject({ playerConnected: false, overlayConnected: true });

    const music = await openOverlay(true, '?source=music');
    const heard: string[] = [];
    music.socket.on('message', (data) => heard.push((JSON.parse(String(data)) as { type: string }).type));
    const shown = vi.fn();
    alerts.socket.on('message', (data) => { if (String(data).includes('RUNGE_OVERLAY_PREVIEW')) shown(); });
    await music.plays(1);
    expect(music.last().song).toMatchObject({ startSeconds: 30 });
    await expect(connections()).resolves.toEqual({ alerts: true, music: true, used: true });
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
    await expect(connections()).resolves.toEqual({ alerts: true, music: null, used: true });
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

  it('changes at once to the song chosen in the panel, and goes back to the previous one', async () => {
    const listed = await api('/playlist', { method: 'POST', body: { song: videoLink(8) } });
    await expect(api(`/playlist/${listed.body.id}/play`, { method: 'POST' })).resolves.toMatchObject({ status: 400, body: { message: 'The music is off.' } });
    await turnOn();
    await add(1);
    await add(2);
    const overlay = await openOverlay();
    await overlay.plays(1);
    expect((await state()).hasPrevious).toBe(false);
    await expect(api(`/playlist/${listed.body.id}/play`, { method: 'POST' })).resolves.toMatchObject({ status: 204 });
    await overlay.plays(8);
    expect(await state()).toMatchObject({ hasPrevious: true, queue: [{ title: 'Song 8', requestedBy: null }, { title: 'Song 2' }] });
    await expect(api('/player', { method: 'POST', body: { action: 'previous' } })).resolves.toMatchObject({ status: 204 });
    await overlay.plays(1);
    expect((await state()).queue).toMatchObject([{ title: 'Song 1' }, { title: 'Song 8' }, { title: 'Song 2' }]);
    overlay.send({ type: 'MUSIC_ENDED', id: overlay.last().song!.id });
    await overlay.plays(8);
    await expect(api('/playlist/999/play', { method: 'POST' })).resolves.toMatchObject({ status: 400 });
  });

  it('starts paused every time the server starts, with its queue, and goes on with play', async () => {
    await turnOn();
    await add(1);
    expect((await state()).settings.paused).toBe(false);
    await application?.stop();
    ({ application, url } = await startTestServer(supervisor));
    expect(await state()).toMatchObject({ settings: { enabled: true, paused: true }, queue: [{ title: 'Song 1' }] });
    const overlay = await openOverlay();
    await overlay.plays(1);
    expect(overlay.last().paused).toBe(true);
    await api('/player', { method: 'POST', body: { action: 'play' } });
    await vi.waitFor(() => expect(overlay.last().paused).toBe(false));

    // One that is off starts to play when it is turned on.
    await api('/settings', { method: 'PUT', body: { enabled: false } });
    await application?.stop();
    ({ application, url } = await startTestServer(supervisor));
    expect((await state()).settings).toMatchObject({ enabled: false, paused: false });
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

describe('listening in RungeBot', () => {
  const listen = (on: boolean, as = cookie) => request(url, `${base}/listen`, { method: 'PUT', body: { on }, cookie: as });
  /** Opens the page it answered, as the panel or the floating window does. */
  const openPanel = async (address: string) => openOverlay(true, new URL(address).search);
  const turnOnHere = async () => {
    const { body } = await listen(true);
    return (body as { url: string }).url;
  };

  beforeEach(async () => {
    await turnOn();
    await add(1);
    await add(2);
    await api('/player', { method: 'POST', body: { action: 'play' } });
  });
  afterEach(() => {
    vi.useRealTimers();
    supervisor.getChannelStatus.mockReturnValue({ running: true, online: false, paused: null });
  });

  it.each([false, true])('silences every overlay, and goes on from the same second both ways (own source: %s)', async (separateSource) => {
    await api('/settings', { method: 'PUT', body: { separateSource } });
    const alerts = await openOverlay();
    const own = await openOverlay(true, '?source=music');
    const stream = separateSource ? own : alerts;
    await stream.plays(1);
    stream.send({ type: 'MUSIC_PROGRESS', id: stream.last().song!.id, seconds: 42 });
    const address = await turnOnHere();
    await vi.waitFor(async () => expect(await state()).toMatchObject({ listening: true }));
    await Promise.all([alerts.plays(null), own.plays(null)]);
    const panel = await openPanel(address);
    await panel.plays(1);
    expect(panel.last().song!.startSeconds).toBeGreaterThanOrEqual(42);
    expect(panel.last().song!.startSeconds).toBeLessThan(48);
    // An overlay that opens meanwhile stays silent, and so does the next song.
    const another = await openOverlay(true, separateSource ? '?source=music' : '');
    panel.send({ type: 'MUSIC_ENDED', id: panel.last().song!.id });
    await panel.plays(2);
    expect([alerts.last().song, own.last().song, another.last().song]).toEqual([null, null, null]);
    panel.send({ type: 'MUSIC_PROGRESS', id: panel.last().song!.id, seconds: 10 });
    await expect(listen(false)).resolves.toMatchObject({ status: 200, body: { url: null } });
    await stream.plays(2);
    // The page that sounded was told to stop well before.
    expect(panel.socket.readyState).toBe(WebSocket.CLOSED);
    expect(stream.last()).toMatchObject({ paused: false });
    expect(stream.last().song!.startSeconds).toBeGreaterThanOrEqual(10);
    await vi.waitFor(() => expect(panel.socket.readyState).toBe(WebSocket.CLOSED));
    await expect(state()).resolves.toMatchObject({ listening: false });
  });

  it('is only for the broadcaster, and only for the page that has its key', async () => {
    await expect(request(url, `${base}/listen`, { method: 'PUT', body: { on: true } })).resolves.toMatchObject({ status: 401 });
    const address = await turnOnHere();
    const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
    for (const query of ['?source=panel', '?source=panel&key=wrong']) {
      const socket = new WebSocket(`${url.replace('http', 'ws')}/events/${token}${query}`);
      await expect(new Promise((resolve) => { socket.once('close', resolve); })).resolves.toBe(1008);
    }
    // Turned on again in another window: the first one lets go.
    const first = await openPanel(address);
    await first.plays(1);
    const second = await openPanel(await turnOnHere());
    await second.plays(1);
    await vi.waitFor(() => expect(first.socket.readyState).toBe(WebSocket.CLOSED));
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    await expect(state()).resolves.toMatchObject({ listening: true, settings: { paused: false } });
  });

  it('pauses the music when its player closes and none opens again, and the panel goes on from there', async () => {
    const alerts = await openOverlay();
    const address = await turnOnHere();
    const panel = await openPanel(address);
    await panel.plays(1);
    panel.send({ type: 'MUSIC_PROGRESS', id: panel.last().song!.id, seconds: 42 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const closed = new Promise((resolve) => { panel.socket.once('close', resolve); });
    panel.socket.close();
    await closed;
    await vi.waitFor(async () => { expect((await state()).playerConnected).toBe(false); });
    await vi.advanceTimersByTimeAsync(14_000);
    expect(alerts.last().song).toBeNull();
    await expect(state()).resolves.toMatchObject({ listening: true, settings: { paused: false } });
    await vi.advanceTimersByTimeAsync(2_000);
    vi.useRealTimers();
    await vi.waitFor(async () => expect(await state()).toMatchObject({ listening: true, playerConnected: false, settings: { paused: true } }));
    expect(alerts.last().song).toBeNull();
    // Another window takes it: paused, at that second, until the person goes on.
    const back = await openPanel(await turnOnHere());
    await back.plays(1);
    expect(back.last()).toMatchObject({ paused: true, song: { startSeconds: 42 } });
    await api('/player', { method: 'POST', body: { action: 'play' } });
    await vi.waitFor(() => expect(back.last().paused).toBe(false));
    expect(alerts.last().song).toBeNull();
    await listen(false);
    await alerts.plays(1);
  });

  it('pauses again when it is started from the chat and no page plays it', async () => {
    const panel = await openPanel(await turnOnHere());
    await panel.plays(1);
    await api('/player', { method: 'POST', body: { action: 'pause' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const closed = new Promise((resolve) => { panel.socket.once('close', resolve); });
    panel.socket.close();
    await closed;
    await vi.waitFor(async () => { expect((await state()).playerConnected).toBe(false); });
    await vi.advanceTimersByTimeAsync(16_000);
    await api('/player', { method: 'POST', body: { action: 'play' } });
    await expect(state()).resolves.toMatchObject({ listening: true, settings: { paused: false } });
    await vi.advanceTimersByTimeAsync(16_000);
    vi.useRealTimers();
    await vi.waitFor(async () => expect(await state()).toMatchObject({ listening: true, settings: { paused: true } }));
  });

  it('goes on when its page loads again or moves to the floating window', async () => {
    const address = await turnOnHere();
    const panel = await openPanel(address);
    await panel.plays(1);
    panel.socket.close();
    const floating = await openPanel(address);
    await floating.plays(1);
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    await expect(state()).resolves.toMatchObject({ listening: true, playerConnected: true, settings: { paused: false } });
  });

  it('pauses when the browser does not let it sound', async () => {
    const panel = await openPanel(await turnOnHere());
    await panel.plays(1);
    panel.send({ type: 'MUSIC_BLOCKED' });
    await vi.waitFor(async () => expect(await state()).toMatchObject({ listening: false, settings: { paused: true } }));
  });

  it('goes back to the stream when it starts, and can be turned on again while live', async () => {
    const alerts = await openOverlay();
    const panel = await openPanel(await turnOnHere());
    await panel.plays(1);
    const online = { running: true, online: true, paused: null };
    supervisor.getChannelStatus.mockReturnValue(online);
    supervisor.options.onStatusChange!(OWNER_USER_ID, online);
    await alerts.plays(1);
    expect(alerts.last().paused).toBe(false);
    await vi.waitFor(() => expect(panel.socket.readyState).toBe(WebSocket.CLOSED));
    await expect(state()).resolves.toMatchObject({ listening: false });
    const again = await openPanel(await turnOnHere());
    await Promise.all([again.plays(1), alerts.plays(null)]);
    // Another change of the status while live does not take it away; the next stream does.
    supervisor.options.onStatusChange!(OWNER_USER_ID, online);
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    await expect(state()).resolves.toMatchObject({ listening: true });
    expect(alerts.last().song).toBeNull();
    supervisor.options.onStatusChange!(OWNER_USER_ID, { ...online, online: false });
    await expect(state()).resolves.toMatchObject({ listening: true });
    supervisor.options.onStatusChange!(OWNER_USER_ID, online);
    await alerts.plays(1);
  });
});
