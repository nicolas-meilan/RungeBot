import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type { MusicPlayerMessage } from '@runge-bot/contracts/music';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import type { ChatUser } from '@runge-bot/core/domain/chat';
import type { RunningApplication } from '../../../apps/server/src/index';
import { bootApp, createTestChannel, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { createAxiosHttpClient } from '../../../apps/server/src/services/httpClient';
import { CHAT_USERS, createFakeChat } from '../../helpers/chat';
import { mockYouTube, videoId, videoLink } from '../../helpers/music';
import { useMockNetwork } from '../../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv, type TestRequest } from '../../helpers/server';

/** The chat, the panel, and the overlay over the same running server: after each step the three have to say the same. */
const network = useMockNetwork();
const supervisor = createSupervisorMock();
let application: RunningApplication | undefined;
let url: string;
let cookie: string;
let base: string;
let channel: ChannelContext;
let socket: WebSocket | undefined;
let overlay: MusicPlayerMessage | undefined;

const start = async () => {
  ({ application, url } = await startTestServer(supervisor));
  cookie = await panelLogin(url, 'streamer');
  // As the running bot builds the use cases of its chat: they tell the server what changed.
  const { createServices } = await import('@runge-bot/core/useCases/index');
  channel = createTestChannel({ services: createServices(getBootedRepos(), { http: createAxiosHttpClient(), onChange: supervisor.options!.onChannelChange }) });
};

const openOverlay = async () => {
  overlay = undefined;
  const token = await getBootedRepos().channels.getOverlayToken(OWNER_USER_ID);
  const opened = new WebSocket(`${url.replace('http', 'ws')}/events/${token}`);
  socket = opened;
  opened.on('message', (data) => {
    const message = JSON.parse(String(data)) as MusicPlayerMessage;
    if (message.type === 'MUSIC_STATE') overlay = message;
  });
  await new Promise((resolve, reject) => { opened.once('open', resolve); opened.once('error', reject); });
  await vi.waitFor(() => { opened.send(JSON.stringify({ type: 'MUSIC_READY', active: true })); expect(overlay).toBeDefined(); }, { interval: 30 });
};

beforeEach(async () => {
  vi.clearAllMocks();
  supervisor.say.mockResolvedValue(true);
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' } });
  mockYouTube(network, { missing: [99] });
  stubServerEnv();
  await bootApp();
  base = `/api/channels/${(await getBootedRepos().users.getUserByTwitchId('1001'))!.publicId}/music`;
  await start();
});

afterEach(async () => {
  socket?.terminate();
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

const api = (path = '', options: TestRequest = {}) => request(url, `${base}${path}`, { ...options, cookie });
const post = (path: string, body?: object) => api(path, { method: 'POST', ...(body ? { body } : {}) });

const say = async (message: string, user: ChatUser = CHAT_USERS.viewer) => {
  const dispatcher = await import('@runge-bot/core/commandDispatcher');
  const chat = createFakeChat();
  await dispatcher.executeCommand({ chat: chat.client, channel, user, ...dispatcher.parseCommandMessage(message) });
  return chat.messages()[0];
};
const mod = (message: string) => say(message, CHAT_USERS.mod);

/** The songs, by number: the first one plays. */
const everywhere = async (...songs: number[]) => {
  const [playing, ...waiting] = songs;
  const { queue } = (await api()).body as { queue: { title: string }[] };
  expect(queue.map(({ title }) => title)).toEqual(songs.map((number) => `Song ${number}`));
  await vi.waitFor(() => expect(overlay?.song?.trackId ?? null).toBe(playing === undefined ? null : videoId(playing)));
  await expect(say('!songs list')).resolves.toBe(waiting.length ? `Waiting: ${waiting.map((number, index) => `${index + 1}. "Song ${number}"`).join(' | ')}` : 'No song is waiting.');
  await expect(say('!currentsong')).resolves.toMatch(playing === undefined ? /^No song is playing\.$/ : new RegExp(`^Now playing: "Song ${playing}" by Artist`));
};
const ends = (type: 'MUSIC_ENDED' | 'MUSIC_ERROR') => socket!.send(JSON.stringify({ type, id: overlay!.song!.id, ...(type === 'MUSIC_ERROR' ? { code: 150 } : {}) }));

it('keeps the chat, the panel, and the overlay on the same songs', async () => {
  // Off, the chat has no music commands.
  await expect(say(`!sr ${videoLink(1)}`)).resolves.toBeUndefined();
  await api('/settings', { method: 'PUT', body: { enabled: true, userLimit: 2, queueLimit: 4, cooldownSeconds: 0 } });
  await openOverlay();
  await everywhere();

  // Added from both sides.
  await expect(say(`!sr ${videoLink(1)}`)).resolves.toBe('@Viewer "Song 1" plays now.');
  await post('/queue', { song: videoLink(2) });
  await expect(say(`!sr ${videoLink(3)}`)).resolves.toBe('@Viewer "Song 3" was added at position 2.');
  await everywhere(1, 2, 3);

  // Repeated, missing, and over each limit: nothing changes.
  await expect(say(`!sr ${videoLink(3)}`)).resolves.toBe('@Viewer "Song 3" is already in the queue.');
  await expect(say(`!sr ${videoLink(1)}`)).resolves.toBe('@Viewer "Song 1" is already in the queue.');
  await expect(say(`!sr ${videoLink(99)}`)).resolves.toBe('@Viewer That video does not exist.');
  await say(`!sr ${videoLink(4)}`);
  await expect(say(`!sr ${videoLink(5)}`)).resolves.toBe('@Viewer You already have 2 songs waiting.');
  await mod(`!sr ${videoLink(5)}`);
  await expect(mod(`!sr ${videoLink(6)}`)).resolves.toBe('@Moddy The queue is full.');
  // The panel does not have the limits of the chat.
  await expect(post('/queue', { song: videoLink(6) })).resolves.toMatchObject({ status: 201 });
  await everywhere(1, 2, 3, 4, 5, 6);

  // Promoted and removed from both sides, also the one that plays.
  await expect(mod('!songs promote 3')).resolves.toBe('"Song 4" plays next.');
  await everywhere(1, 4, 2, 3, 5, 6);
  const { queue } = (await api()).body as { queue: { id: number }[] };
  await post(`/queue/${queue[5]!.id}/promote`);
  await everywhere(1, 6, 4, 2, 3, 5);
  await expect(mod('!songs delete 5')).resolves.toBe('"Song 5" was removed.');
  await api(`/queue/${queue[2]!.id}`, { method: 'DELETE' });
  await everywhere(1, 6, 4, 3);
  await api(`/queue/${queue[0]!.id}`, { method: 'DELETE' });
  await everywhere(6, 4, 3);

  // Skipped from both sides, and one that cannot be played.
  await expect(mod('!songs skip')).resolves.toBe('"Song 6" was skipped.');
  await everywhere(4, 3);
  await post('/player', { action: 'skip' });
  await everywhere(3);
  await say(`!sr ${videoLink(7)}`);
  ends('MUSIC_ERROR');
  await vi.waitFor(() => expect(supervisor.say.mock.calls.at(-1)?.[1]).toBe('"Song 3" was skipped: it cannot be played outside YouTube.'));
  await everywhere(7);

  // What one side pauses or turns down, the others see.
  await mod('!songs pause');
  await mod('!songs volume 15');
  await vi.waitFor(() => expect(overlay).toMatchObject({ paused: true, volume: 15 }));
  expect((await api()).body.settings).toMatchObject({ paused: true, volume: 15 });
  await post('/player', { action: 'play' });
  await vi.waitFor(() => expect(overlay).toMatchObject({ paused: false }));

  // The playlist: filled from both sides, it plays when the queue ends, and a request goes before it.
  await expect(mod('!songs save')).resolves.toBe('"Song 7" was saved in the playlist.');
  await expect(mod('!songs save')).resolves.toMatch(/already in the playlist/);
  await post('/playlist/import', { provider: 'youtube', trackIds: [videoId(7), videoId(8)] });
  await expect(say('!songs playlist')).resolves.toBe('Playlist: 1. "Song 7" | 2. "Song 8"');
  expect((await api('/playlist')).body).toHaveLength(2);
  ends('MUSIC_ENDED');
  await vi.waitFor(() => expect(overlay?.song?.trackId).toBe(videoId(8)));
  await everywhere(8);
  await say(`!sr ${videoLink(9)}`);
  await everywhere(8, 9);
  ends('MUSIC_ENDED');
  await vi.waitFor(() => expect(overlay?.song?.trackId).toBe(videoId(9)));
  await everywhere(9);
});

it('goes on after a restart with the songs that waited, and their playlist', async () => {
  await api('/settings', { method: 'PUT', body: { enabled: true, cooldownSeconds: 0 } });
  for (const number of [1, 2, 3]) await post('/queue', { song: videoLink(number) });
  await post('/playlist', { song: videoLink(8) });
  await openOverlay();
  await everywhere(1, 2, 3);
  await application!.stop();
  await start();
  await openOverlay();
  await everywhere(1, 2, 3);
  expect((await api('/playlist')).body).toMatchObject([{ title: 'Song 8' }]);
  ends('MUSIC_ENDED');
  await vi.waitFor(() => expect(overlay?.song?.trackId).toBe(videoId(2)));
  await everywhere(2, 3);
});
