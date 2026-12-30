import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import type { ChatUser } from '@runge-bot/core/domain/chat';
import { bootApp, createTestChannel, getBootedRepos, OWNER_USER_ID, query } from '../../helpers/app';
import { CHAT_USERS, chatUser, createFakeChat, type FakeChat } from '../../helpers/chat';
import { mockSpotify, mockYouTube, SPOTIFY_ID, spotifyId, spotifyPlaylist, spotifyTrack, searchResults, videoId, videoLink } from '../../helpers/music';
import { useMockNetwork } from '../../helpers/network';

const network = useMockNetwork();
let dispatcher: typeof import('@runge-bot/core/commandDispatcher');
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  await bootApp();
  dispatcher = await import('@runge-bot/core/commandDispatcher');
  chat = createFakeChat();
  channel = createTestChannel();
  mockYouTube(network);
});

const music = () => channel.services.music;
/** Without the cooldown, which would stop a person's next message. */
const turnOn = () => music().saveSettings(OWNER_USER_ID, { enabled: true, cooldownSeconds: 0 });

/** What the bot answers to a message; undefined when it says nothing. */
const say = async (message: string, user: ChatUser = CHAT_USERS.viewer): Promise<string | undefined> => {
  chat.clear();
  const { command, value } = dispatcher.parseCommandMessage(message);
  await dispatcher.executeCommand({ chat: chat.client, channel, user, command, value });
  return chat.messages()[0];
};
const titles = async () => (await music().getQueue(OWNER_USER_ID)).map(({ title }) => title);
const addCommand = (...aliases: string[]) => channel.services.commands.addCommand(OWNER_USER_ID, aliases, { response: 'Mine' }, '');

describe('music commands in chat', () => {
  it('do nothing while the music is off', async () => {
    await expect(say('!songs')).resolves.toBeUndefined();
    await expect(say(`!sr ${videoLink(1)}`)).resolves.toBeUndefined();
    await expect(titles()).resolves.toEqual([]);
  });

  it('request songs by link and tell how the queue goes', async () => {
    await turnOn();
    await expect(say('!currentsong')).resolves.toBe('No song is playing.');
    await expect(say(`!sr ${videoLink(1)}`)).resolves.toBe('@Viewer "Song 1" plays now.');
    await expect(say(`!songs request ${videoLink(2)}`)).resolves.toBe('@Viewer "Song 2" was added at position 1.');
    await expect(say(`!SR ${videoLink(3)}`, CHAT_USERS.vip)).resolves.toBe('@Vippy "Song 3" was added at position 2.');
    await expect(say('!currentsong')).resolves.toBe(`Now playing: "Song 1" by Artist, requested by Viewer ${videoLink(1)}`);
    await expect(say('!songs next')).resolves.toBe(`Next song: "Song 2" by Artist, requested by Viewer ${videoLink(2)}`);
    await expect(say('!songs')).resolves.toBe('Waiting: 1. "Song 2" | 2. "Song 3"');
    await expect(say('!songs list')).resolves.toBe('Waiting: 1. "Song 2" | 2. "Song 3"');
    await expect(say('!songs dance')).resolves.toMatch(/^Usage: !songs request\|current\|/);
  });

  it('make each person wait between two of them, but not the mods nor the broadcaster', async () => {
    await music().saveSettings(OWNER_USER_ID, { enabled: true });
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ cooldownSeconds: 1 });
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await expect(say('!currentsong')).resolves.toBe('No song is playing.');
    now.mockReturnValue(1_000_999);
    await expect(say('!songs next')).resolves.toBeUndefined();
    await expect(say('!songs next', CHAT_USERS.vip)).resolves.toBeTruthy();
    for (const user of [CHAT_USERS.mod, CHAT_USERS.broadcaster]) for (let time = 0; time < 2; time += 1) await expect(say('!currentsong', user)).resolves.toBe('No song is playing.');
    // What it did not answer does not make the wait longer.
    now.mockReturnValue(1_001_000);
    await expect(say('!songs next')).resolves.toBeTruthy();
    now.mockRestore();
  });

  it('say that a song waits for the music to go on while it is paused', async () => {
    await turnOn();
    await music().saveSettings(OWNER_USER_ID, { paused: true });
    await expect(say(`!sr ${videoLink(1)}`)).resolves.toBe('@Viewer "Song 1" plays when the music goes on: it is paused.');
    await expect(say(`!sr ${videoLink(2)}`)).resolves.toBe('@Viewer "Song 2" was added at position 1.');
  });

  it('have their help, each one with who uses it, only while they are on', async () => {
    await expect(say('!help songs')).resolves.not.toContain('request songs');
    await turnOn();
    await expect(say('!help')).resolves.toBeTruthy();
    await expect(say('!help songs')).resolves.toBe('!songs: request songs and control the music; usage: '
      + '!songs request|current|next|list|playlist|skip|delete|promote|pause|play|volume|save. See one with !help !songs skip.');
    await expect(say('!help !songs skip')).resolves.toBe('!songs skip: skips the song that is playing; usage: !songs skip; permission: moderadores.');
    await expect(say('!help sr')).resolves.toBe('!sr: adds a song to the queue; usage: !songs request <YouTube or Spotify link, or song name> or !sr <YouTube or Spotify link, or song name>; permission: todos.');
    await music().saveCommand(OWNER_USER_ID, 'request', { enabled: true, allowedRoles: [UserRole.VIP, UserRole.MOD] });
    await expect(say('!help songs request')).resolves.toMatch(/usage: !songs request <YouTube or Spotify link, or song name> .*permission: vips, moderadores\.$/i);
    await music().saveCommand(OWNER_USER_ID, 'skip', { enabled: false, allowedRoles: [] });
    await expect(say('!help songs skip')).resolves.toBe('!songs skip is off in this channel.');
    await music().saveShortcut(OWNER_USER_ID, 'sr', false);
    await expect(say('!help sr')).resolves.not.toContain('adds a song');
  });

  it('let moderators handle the player, and nobody below them', async () => {
    await turnOn();
    for (const song of [1, 2, 3, 4]) await say(`!sr ${videoLink(song)}`, CHAT_USERS.mod);
    for (const command of ['skip', 'delete 1', 'promote 2', 'pause', 'play', 'volume 10', 'save']) {
      await expect(say(`!songs ${command}`)).resolves.toMatch(/permission|allowed/i);
    }
    await expect(titles()).resolves.toEqual(['Song 1', 'Song 2', 'Song 3', 'Song 4']);

    await expect(say('!songs promote 3', CHAT_USERS.mod)).resolves.toBe('"Song 4" plays next.');
    await expect(say('!songs delete 2', CHAT_USERS.mod)).resolves.toBe('"Song 2" was removed.');
    await expect(titles()).resolves.toEqual(['Song 1', 'Song 4', 'Song 3']);
    await expect(say('!songs delete 9', CHAT_USERS.mod)).resolves.toBe('@Moddy There is no song 9 waiting.');
    await expect(say('!songs delete', CHAT_USERS.mod)).resolves.toBe('@Moddy Write the number of the song: see !songs list.');
    await expect(say('!songs save', CHAT_USERS.mod)).resolves.toBe('"Song 1" was saved in the playlist.');
    await expect(say('!songs save', CHAT_USERS.mod)).resolves.toBe('@Moddy "Song 1" is already in the playlist.');
    await expect(say('!songs playlist')).resolves.toBe('Playlist: 1. "Song 1"');
    await expect(say('!songs skip', CHAT_USERS.mod)).resolves.toBe('"Song 1" was skipped.');
    await expect(titles()).resolves.toEqual(['Song 4', 'Song 3']);

    await expect(say('!songs pause', CHAT_USERS.mod)).resolves.toBe('Music paused.');
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ paused: true });
    await expect(say('!songs play', CHAT_USERS.mod)).resolves.toBe('Music playing.');
    await expect(say('!songs volume', CHAT_USERS.mod)).resolves.toBe('Volume: 50.');
    await expect(say('!songs volume 35%', CHAT_USERS.mod)).resolves.toBe('Volume: 35.');
    await expect(say('!songs volume 101', CHAT_USERS.mod)).resolves.toBe('@Moddy The volume goes from 0 to 100.');
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ paused: false, volume: 35 });
  });

  it('follow the roles and the switch of each command, also through its shortcut', async () => {
    await turnOn();
    await music().saveCommand(OWNER_USER_ID, 'request', { enabled: true, allowedRoles: [UserRole.SUBSCRIPTOR] });
    await expect(say(`!sr ${videoLink(1)}`)).resolves.toMatch(/permission|allowed/i);
    await expect(say(`!sr ${videoLink(1)}`, CHAT_USERS.subscriber)).resolves.toContain('plays now');
    await music().saveCommand(OWNER_USER_ID, 'request', { enabled: false, allowedRoles: [UserRole.BASIC] });
    await expect(say(`!sr ${videoLink(2)}`)).resolves.toBeUndefined();
    await expect(say(`!songs request ${videoLink(2)}`)).resolves.toBeUndefined();
    await music().saveShortcut(OWNER_USER_ID, 'currentsong', false);
    await expect(say('!currentsong')).resolves.toBeUndefined();
    await expect(say('!songs current')).resolves.toContain('Song 1');
  });

  it('show in !commands only while the music is on', async () => {
    await expect(say('!commands')).resolves.not.toContain('!songs');
    await turnOn();
    await expect(say('!commands')).resolves.toContain('!songs');
  });
});

describe('the limits of the requests', () => {
  it('are per person and for the whole queue, and moderators only have the second', async () => {
    await turnOn();
    await music().saveSettings(OWNER_USER_ID, { userLimit: 1, queueLimit: 3 });
    await say(`!sr ${videoLink(1)}`);
    await say(`!sr ${videoLink(2)}`);
    await expect(say(`!sr ${videoLink(3)}`)).resolves.toBe('@Viewer You already have 1 song waiting.');
    await expect(say(`!sr ${videoLink(2)}`, CHAT_USERS.vip)).resolves.toBe('@Vippy "Song 2" is already in the queue.');
    await expect(say(`!sr ${videoLink(3)}`, CHAT_USERS.mod)).resolves.toContain('position 2');
    await expect(say(`!sr ${videoLink(4)}`, CHAT_USERS.mod)).resolves.toContain('position 3');
    await expect(say(`!sr ${videoLink(5)}`, CHAT_USERS.mod)).resolves.toBe('@Moddy The queue is full.');
  });

  it('leave the chosen roles, and no other, out of the one per person', async () => {
    await turnOn();
    expect((await music().getSettings(OWNER_USER_ID)).exemptRoles).toEqual([UserRole.MOD]);
    await music().saveSettings(OWNER_USER_ID, { userLimit: 1, exemptRoles: [UserRole.VIP, UserRole.SUBSCRIPTOR] });
    expect((await music().getSettings(OWNER_USER_ID)).exemptRoles).toEqual([UserRole.SUBSCRIPTOR, UserRole.VIP]);
    for (const song of [1, 2, 3]) await expect(say(`!sr ${videoLink(song)}`, CHAT_USERS.subscriber)).resolves.toMatch(/now|position/);
    await say(`!sr ${videoLink(4)}`);
    await expect(say(`!sr ${videoLink(5)}`)).resolves.toContain('already have 1 song');
    await say(`!sr ${videoLink(5)}`, CHAT_USERS.mod);
    await expect(say(`!sr ${videoLink(6)}`, CHAT_USERS.mod)).resolves.toContain('already have 1 song');
    // Saving something else keeps them, and none is only the broadcaster.
    await music().saveSettings(OWNER_USER_ID, { userLimit: 2 });
    expect((await music().getSettings(OWNER_USER_ID)).exemptRoles).toHaveLength(2);
    await music().saveSettings(OWNER_USER_ID, { exemptRoles: [] });
    expect((await music().getSettings(OWNER_USER_ID)).exemptRoles).toEqual([]);
  });

  it('take the whole playlist and nothing else when only it can be requested', async () => {
    await turnOn();
    await music().addToPlaylist(OWNER_USER_ID, videoLink(7));
    await music().saveSettings(OWNER_USER_ID, { playlistOnly: true });
    await expect(say(`!sr ${videoLink(1)}`)).resolves.toBe('@Viewer Only the songs of the playlist can be requested.');
    await expect(say('!sr song 7')).resolves.toBe('@Viewer "Song 7" plays now.');
  });

  it.each([
    [{ volume: 101 }], [{ volume: 1.5 }], [{ queueLimit: 0 }], [{ userLimit: 101 }], [{ maxDurationSeconds: 5 }], [{ cooldownSeconds: -1 }], [{ cooldownSeconds: 86401 }],
    [{ layout: { x: 0, y: 0, width: 199, height: 300 } }], [{ layout: { x: 1800, y: 0, width: 200, height: 200 } }],
  ])('refuse settings out of their range: %j', async (changes) => {
    await expect(music().saveSettings(OWNER_USER_ID, changes)).rejects.toMatchObject({ name: 'MusicError' });
  });
});

describe('searching by name', () => {
  const SEARCH = 'https://www.youtube.com/youtubei/v1/search';
  /** YouTube's own search, answering these videos; the names it was asked. */
  const mockSearch = (...videos: Parameters<typeof searchResults>[0]) => {
    const asked: string[] = [];
    network.use(http.post(SEARCH, async ({ request }) => {
      asked.push((await request.json() as { query: string }).query);
      return HttpResponse.json(searchResults(videos));
    }));
    return asked;
  };

  it('works without a key, with the first song that can be played', async () => {
    mockYouTube(network, { missing: [4] });
    const asked = mockSearch({ id: videoId(4) }, { id: videoId(5) });
    await turnOn();
    await expect(say('!sr never gonna give you up')).resolves.toBe('@Viewer "Song 5" plays now.');
    expect(asked).toEqual(['never gonna give you up']);
  });

  it('says that nothing was found, or that a link is needed', async () => {
    mockSearch();
    await turnOn();
    await expect(say('!sr qwpoei zxcmnb')).resolves.toBe('@Viewer No song was found with that name.');
    network.use(http.post(SEARCH, () => new HttpResponse(null, { status: 403 })));
    await expect(say('!sr qwpoei zxcmnb')).resolves.toBe('@Viewer The search is not working now. Use a YouTube link.');
    await expect(say('!sr')).resolves.toBe('@Viewer Write the name of a song, or its YouTube or Spotify link, after the command.');
    await expect(say('!sr https://open.spotify.com/track/1')).resolves.toBe('@Viewer Only links of a song on YouTube or Spotify work.');
  });

  it('takes the song from the playlist when it is surely that one', async () => {
    const asked = mockSearch({ id: videoId(9) });
    await turnOn();
    await music().addToPlaylist(OWNER_USER_ID, videoLink(7));
    await music().addToPlaylist(OWNER_USER_ID, videoLink(8));
    await expect(say('!sr ARTIST song 7')).resolves.toBe('@Viewer "Song 7" plays now.');
    expect(asked).toEqual([]);
    // One word of the title is not enough.
    await expect(say('!sr song')).resolves.toMatch(/^@Viewer "Song 9"/);
    expect(asked).toEqual(['song']);
  });

  it('does not ask YouTube for who has no room left, nor without end', async () => {
    const asked = mockSearch();
    await turnOn();
    for (const number of [1, 2]) await say(`!sr ${videoLink(number)}`);
    await music().saveSettings(OWNER_USER_ID, { userLimit: 1 });
    await expect(say('!sr another')).resolves.toBe('@Viewer You already have 1 song waiting.');
    expect(asked).toEqual([]);
    const ask = () => music().request(OWNER_USER_ID, 'another', { twitchId: null, name: 'x' }, { limit: 'none' });
    for (let turn = 0; turn < 20; turn += 1) await expect(ask()).rejects.toThrow('No song was found with that name.');
    await expect(ask()).rejects.toThrow('Too many searches in a minute.');
    expect(asked).toHaveLength(20);
  });

  it('goes on without the key when it stops working', async () => {
    mockSearch({ id: videoId(6) });
    await turnOn();
    await music().setProviderKey(OWNER_USER_ID, 'youtube', 'my-key');
    network.use(http.get('https://www.googleapis.com/youtube/v3/search', () => new HttpResponse(null, { status: 403 })));
    await expect(say('!sr the sixth song')).resolves.toBe('@Viewer "Song 6" plays now.');
  });

  it('uses the key of the channel, which is stored encrypted', async () => {
    await turnOn();
    await music().setProviderKey(OWNER_USER_ID, 'youtube', ' my-key ');
    network.use(http.get('https://www.googleapis.com/youtube/v3/search', ({ request }) => (
      request.headers.get('x-goog-api-key') === 'my-key' ? HttpResponse.json({ items: [{ id: { videoId: videoId(9) } }] }) : new HttpResponse(null, { status: 400 })
    )));
    await expect(say('!sr the ninth song')).resolves.toBe('@Viewer "Song 9" plays now.');
    const [row] = await query<{ api_key: string }>('SELECT api_key FROM music_provider_key');
    expect(row!.api_key).toMatch(/^v1:/);
    expect(row!.api_key).not.toContain('my-key');
    await expect(music().setProviderKey(OWNER_USER_ID, 'youtube', 'two words')).rejects.toThrow('That is not an API key.');
    await music().setProviderKey(OWNER_USER_ID, 'youtube', null);
    await expect(music().hasProviderKey(OWNER_USER_ID, 'youtube')).resolves.toBe(false);
  });

  it('says that a video does not exist', async () => {
    mockYouTube(network, { missing: [4] });
    await turnOn();
    await expect(say(`!sr ${videoLink(4)}`)).resolves.toBe('@Viewer That video does not exist.');
  });
});

describe('links of Spotify', () => {
  const SEARCH = 'https://www.youtube.com/youtubei/v1/search';
  const LINK = `https://open.spotify.com/track/${SPOTIFY_ID}?si=abc`;
  const PLAYLIST = spotifyId(1);
  /** YouTube's search has every song of "Artist" called "Song <number>", but the ones in `missing`. */
  const mockSearch = ({ missing = [] as number[] } = {}) => {
    const asked: string[] = [];
    network.use(http.post(SEARCH, async ({ request }) => {
      const { query: name } = await request.json() as { query: string };
      asked.push(name);
      const number = Number(/\d+/.exec(name)?.[0]);
      return HttpResponse.json(searchResults(missing.includes(number) ? [{ id: videoId(999), title: 'Another thing' }] : [
        { id: videoId(900 + number), title: `Song ${number} (Live)`, channel: 'Artist' }, { id: videoId(number), title: `Song ${number}`, channel: 'Artist - Topic' },
      ]));
    }));
    return asked;
  };
  const songs = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => ({ title: `Song ${from + index}`, artists: 'Artist' }));
  const importMine = () => music().importSpotifyPlaylist(OWNER_USER_ID, PLAYLIST);
  const saved = async () => (await music().getPlaylist(OWNER_USER_ID)).map(({ title }) => title);

  it('request the song of YouTube, from the chat and from the panel', async () => {
    mockSpotify(network, { [SPOTIFY_ID]: spotifyTrack('Song 5', ['Artist'], 214) });
    const asked = mockSearch();
    await turnOn();
    await expect(say(`!sr ${LINK}`)).resolves.toBe('@Viewer "Song 5" plays now.');
    expect(asked).toEqual(['Song 5 Artist']);
    await expect(say('!currentsong')).resolves.toBe(`Now playing: "Song 5" by Artist, requested by Viewer ${videoLink(5)}`);
    await music().addToPlaylist(OWNER_USER_ID, LINK);
    await expect(saved()).resolves.toEqual(['Song 5']);
  });

  it('take the song from the playlist without looking for it, also when only its songs can be asked for', async () => {
    mockSpotify(network, { [SPOTIFY_ID]: spotifyTrack('Song 7 - 2011 Remaster', ['Artist'], 214), [spotifyId(8)]: spotifyTrack('Song 8', ['Artist'], 214, spotifyId(8)) });
    const asked = mockSearch();
    await turnOn();
    await music().saveSettings(OWNER_USER_ID, { playlistOnly: true });
    await music().addToPlaylist(OWNER_USER_ID, videoLink(7));
    await expect(say(`!sr ${LINK}`)).resolves.toBe('@Viewer "Song 7" plays now.');
    await expect(say(`!sr https://open.spotify.com/track/${spotifyId(8)}`)).resolves.toMatch(/playlist/);
    expect(asked).toEqual([]);
  });

  it('follow the short ones of the phone', async () => {
    mockSpotify(network, { [SPOTIFY_ID]: spotifyTrack('Song 5', ['Artist'], 214) });
    mockSearch();
    await turnOn();
    const leadTo = (path: string) => network.use(http.get('https://open.spotify.com/oembed', ({ request }) => {
      expect(new URL(request.url).searchParams.get('url')).toBe('https://spotify.link/hRkBrwub9xb');
      return HttpResponse.json({ iframe_url: `https://open.spotify.com/embed/${path}?utm_source=oembed` });
    }));
    leadTo(`track/${SPOTIFY_ID}`);
    await expect(say('!sr https://spotify.link/hRkBrwub9xb')).resolves.toBe('@Viewer "Song 5" plays now.');
    leadTo(`playlist/${PLAYLIST}`);
    await expect(say('!sr https://spotify.link/hRkBrwub9xb')).resolves.toBe('@Viewer Only links of a song on YouTube or Spotify work.');
  });

  it('say what is wrong, and the rest goes on without Spotify', async () => {
    mockSpotify(network, { [SPOTIFY_ID]: spotifyTrack('Song 3', ['Artist'], 214) });
    mockSearch({ missing: [3] });
    await turnOn();
    await expect(say(`!sr ${LINK}`)).resolves.toBe('@Viewer That song was not found. Try another link.');
    await expect(say(`!sr https://open.spotify.com/track/${spotifyId(2)}`)).resolves.toBe('@Viewer That song is not on Spotify.');
    for (const path of ['album', 'playlist', 'artist', 'episode']) {
      await expect(say(`!sr https://open.spotify.com/${path}/${SPOTIFY_ID}`)).resolves.toBe('@Viewer Only links of a song on YouTube or Spotify work.');
    }
    network.use(http.get('https://open.spotify.com/embed/:kind/:id', () => new HttpResponse('changed', { status: 200 })));
    await expect(say(`!sr ${LINK}`)).resolves.toBe('@Viewer Spotify is not answering. Use the name of the song or a YouTube link.');
    await expect(titles()).resolves.toEqual([]);
    await expect(say(`!sr ${videoLink(1)}`)).resolves.toBe('@Viewer "Song 1" plays now.');
  });

  it('are not read for who has no room left, nor without end', async () => {
    let read = 0;
    network.use(http.get('https://open.spotify.com/embed/:kind/:id', () => { read += 1; return new HttpResponse(null, { status: 404 }); }));
    await turnOn();
    for (const number of [1, 2]) await say(`!sr ${videoLink(number)}`);
    await music().saveSettings(OWNER_USER_ID, { userLimit: 1 });
    await expect(say(`!sr ${LINK}`)).resolves.toBe('@Viewer You already have 1 song waiting.');
    expect(read).toBe(0);
    const ask = () => music().request(OWNER_USER_ID, LINK, { twitchId: null, name: 'x' }, { limit: 'none' });
    for (let turn = 0; turn < 20; turn += 1) await expect(ask()).rejects.toThrow('That song is not on Spotify.');
    await expect(ask()).rejects.toThrow('Too many searches in a minute.');
    expect(read).toBe(20);
  });

  it('add a whole playlist in its order, without the ones that are not found', async () => {
    mockSpotify(network, { [PLAYLIST]: spotifyPlaylist([...songs(1, 20), { title: 'A podcast', artists: 'Somebody', type: 'episode' }]) });
    const asked = mockSearch({ missing: [4, 7, 9, 13, 20] });
    await expect(importMine()).resolves.toEqual({ added: 15, repeated: 0, unplayable: 5, noRoom: 0, failed: 0 });
    await expect(saved()).resolves.toEqual([1, 2, 3, 5, 6, 8, 10, 11, 12, 14, 15, 16, 17, 18, 19].map((number) => `Song ${number}`));
    // Again, only the ones that it does not have are looked for.
    asked.length = 0;
    await expect(importMine()).resolves.toEqual({ added: 0, repeated: 15, unplayable: 5, noRoom: 0, failed: 0 });
    expect(asked).toHaveLength(5);
  });

  it('stop at the most songs a playlist has, and when YouTube stops answering', async () => {
    mockSpotify(network, { [PLAYLIST]: spotifyPlaylist(songs(1101, 1110)) });
    const asked = mockSearch();
    await music().importPlaylist(OWNER_USER_ID, 'youtube', Array.from({ length: 998 }, (_, index) => videoId(index + 1)));
    await expect(importMine()).resolves.toEqual({ added: 2, repeated: 0, unplayable: 0, noRoom: 8, failed: 0 });
    expect(asked).toHaveLength(2);
    await music().clearPlaylist(OWNER_USER_ID);
    network.use(http.post(SEARCH, () => { asked.push('refused'); return new HttpResponse(null, { status: 429 }); }));
    asked.length = 0;
    await expect(importMine()).resolves.toEqual({ added: 0, repeated: 0, unplayable: 0, noRoom: 0, failed: 10 });
    expect(asked).toHaveLength(4);
  });

  it('bring one playlist at a time, and say when it cannot be read', async () => {
    mockSpotify(network, { [PLAYLIST]: spotifyPlaylist(songs(1, 3)), [spotifyId(2)]: spotifyPlaylist([], spotifyId(2)) });
    mockSearch();
    const first = importMine();
    await expect(importMine()).rejects.toThrow('Another Spotify playlist is being added.');
    await expect(first).resolves.toMatchObject({ added: 3 });
    await expect(music().importSpotifyPlaylist(OWNER_USER_ID, spotifyId(2))).rejects.toThrow('That Spotify playlist has no songs.');
    await expect(music().importSpotifyPlaylist(OWNER_USER_ID, spotifyId(3))).rejects.toThrow('That Spotify playlist is private or does not exist.');
    await expect(importMine()).resolves.toMatchObject({ repeated: 3 });
  });
});

describe('importing a playlist', () => {
  const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => videoId(from + index));

  it('adds its songs in order, and counts the ones it skips', async () => {
    mockYouTube(network, { missing: [4, 7] });
    await music().addToPlaylist(OWNER_USER_ID, videoLink(2));
    await expect(music().importPlaylist(OWNER_USER_ID, 'youtube', [...ids(1, 12), videoId(1)])).resolves.toEqual({ added: 9, repeated: 2, unplayable: 2, noRoom: 0, failed: 0 });
    expect((await music().getPlaylist(OWNER_USER_ID)).map(({ title }) => title)).toEqual([2, 1, 3, 5, 6, 8, 9, 10, 11, 12].map((number) => `Song ${number}`));
    // Again, nothing changes.
    await expect(music().importPlaylist(OWNER_USER_ID, 'youtube', ids(1, 3))).resolves.toEqual({ added: 0, repeated: 3, unplayable: 0, noRoom: 0, failed: 0 });
  });

  it('stops at the most songs a playlist has, whoever cannot be played', async () => {
    mockYouTube(network, { missing: [998] });
    await music().importPlaylist(OWNER_USER_ID, 'youtube', ids(1, 995));
    await expect(music().importPlaylist(OWNER_USER_ID, 'youtube', ids(996, 1010))).resolves.toEqual({ added: 5, repeated: 0, unplayable: 1, noRoom: 9, failed: 0 });
    await expect(music().getPlaylist(OWNER_USER_ID)).resolves.toHaveLength(1000);
    await expect(music().addToPlaylist(OWNER_USER_ID, videoLink(1900))).rejects.toThrow('A playlist has at most 1000 songs.');
  });

  it('gives up when YouTube stops answering, and says how many are left', async () => {
    let asked = 0;
    network.use(http.get('https://www.youtube.com/oembed', () => {
      asked += 1;
      return new HttpResponse(null, { status: 500 });
    }));
    await expect(music().importPlaylist(OWNER_USER_ID, 'youtube', ids(1, 100))).resolves.toEqual({ added: 0, repeated: 0, unplayable: 0, noRoom: 0, failed: 100 });
    expect(asked).toBe(8);
  });

  it('refuses what is not an ID of the provider', async () => {
    await expect(music().importPlaylist(OWNER_USER_ID, 'youtube', ['https://evil.test'])).rejects.toThrow('That is not a playlist.');
  });

  it('empties the queue but the song that plays, and the playlist', async () => {
    await turnOn();
    for (const number of [1, 2, 3]) await music().request(OWNER_USER_ID, videoLink(number), { twitchId: null, name: 'x' }, { limit: 'none' });
    await expect(music().clearQueue(OWNER_USER_ID)).resolves.toBe(2);
    expect((await music().getQueue(OWNER_USER_ID)).map(({ title }) => title)).toEqual(['Song 1']);
    await music().importPlaylist(OWNER_USER_ID, 'youtube', ids(1, 3));
    await expect(music().clearPlaylist(OWNER_USER_ID)).resolves.toBe(3);
    await expect(music().getPlaylist(OWNER_USER_ID)).resolves.toEqual([]);
  });
});

describe('the names of the music commands', () => {
  it('cannot be taken by a command while they are on', async () => {
    await turnOn();
    for (const name of ['songs', 'sr', 'currentsong']) {
      await expect(addCommand(name)).rejects.toThrow(`!${name} is a music command. Use another name, or turn it off in Music.`);
    }
    await expect(addCommand('free', 'sr')).rejects.toThrow('!sr is a music command');
    await music().saveShortcut(OWNER_USER_ID, 'sr', false);
    await addCommand('sr');
    await expect(say('!sr')).resolves.toBe('Mine');
    await music().saveSettings(OWNER_USER_ID, { enabled: false });
    await addCommand('songs');
    await expect(say('!songs')).resolves.toBe('Mine');
  });

  it('do not let the music be turned on while a command is called !songs', async () => {
    await addCommand('songs');
    expect(music().isNameTaken(OWNER_USER_ID)).toBe(true);
    await expect(turnOn()).rejects.toThrow('A command of the channel is called !songs. Rename it to turn the music on.');
    await channel.services.commands.removeCommand(OWNER_USER_ID, 'songs');
    await expect(turnOn()).resolves.toMatchObject({ enabled: true });
  });

  it('leave a taken shortcut off, one by one, until the command is renamed', async () => {
    await addCommand('sr');
    await turnOn();
    await expect(music().getShortcuts(OWNER_USER_ID)).resolves.toEqual([
      { name: 'sr', enabled: false, taken: true }, { name: 'currentsong', enabled: true, taken: false },
    ]);
    await expect(say(`!sr ${videoLink(1)}`)).resolves.toBe('Mine');
    await expect(say(`!songs request ${videoLink(1)}`)).resolves.toContain('plays now');
    await expect(music().saveShortcut(OWNER_USER_ID, 'sr', true)).rejects.toThrow('A command of the channel is called !sr. Rename it to turn this one on.');
    await channel.services.commands.removeCommand(OWNER_USER_ID, 'sr');
    await music().saveShortcut(OWNER_USER_ID, 'sr', true);
    await expect(say(`!sr ${videoLink(2)}`)).resolves.toContain('position 1');
  });
});

describe('the queue and the playlist', () => {
  it('never use an ID twice, so the overlay does not take a new song for the last one', async () => {
    const requester = { twitchId: '1', name: 'a' };
    const ids: number[] = [];
    for (let turn = 0; turn < 5; turn += 1) {
      const { item } = await music().request(OWNER_USER_ID, videoLink(1), requester);
      ids.push(item.id);
      await music().finish(OWNER_USER_ID, item.id);
    }
    expect(new Set(ids).size).toBe(5);
  });

  it('only end the song that plays', async () => {
    const requester = { twitchId: '1', name: 'a' };
    const first = await music().request(OWNER_USER_ID, videoLink(1), requester);
    const second = await music().request(OWNER_USER_ID, videoLink(2), requester);
    await expect(music().finish(OWNER_USER_ID, second.item.id)).resolves.toBeUndefined();
    await expect(music().finish(OWNER_USER_ID, first.item.id)).resolves.toMatchObject({ title: 'Song 1' });
    await expect(titles()).resolves.toEqual(['Song 2']);
  });

  it('fill an empty queue from the playlist, without repeating the last song when there is another', async () => {
    await music().addToPlaylist(OWNER_USER_ID, videoLink(1));
    await expect(music().fillFromPlaylist(OWNER_USER_ID)).resolves.toBe(false);
    await turnOn();
    await music().addToPlaylist(OWNER_USER_ID, videoLink(2));
    for (let turn = 0; turn < 6; turn += 1) {
      const last = { provider: 'youtube' as const, trackId: videoId(1), title: '', artist: '' };
      await expect(music().fillFromPlaylist(OWNER_USER_ID, last)).resolves.toBe(true);
      await expect(titles()).resolves.toEqual(['Song 2']);
      await music().skip(OWNER_USER_ID);
    }
    await say(`!sr ${videoLink(3)}`);
    await expect(music().fillFromPlaylist(OWNER_USER_ID)).resolves.toBe(false);
  });

  it('play a song of the playlist now, and the ones that wait go on after it', async () => {
    const listed = await music().addToPlaylist(OWNER_USER_ID, videoLink(8));
    await expect(music().playFromPlaylist(OWNER_USER_ID, listed.id)).rejects.toThrow('The music is off.');
    await turnOn();
    await music().playFromPlaylist(OWNER_USER_ID, listed.id);
    await expect(titles()).resolves.toEqual(['Song 8']);
    for (const number of [1, 2, 3]) await say(`!sr ${videoLink(number)}`, chatUser({ id: '9', username: 'nine' }));
    await music().skip(OWNER_USER_ID);
    await music().saveSettings(OWNER_USER_ID, { paused: true });
    await music().playFromPlaylist(OWNER_USER_ID, listed.id);
    await expect(titles()).resolves.toEqual(['Song 8', 'Song 2', 'Song 3']);
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ paused: false });
    // One that somebody asked for comes from the queue, and is not there twice.
    const waiting = await music().addToPlaylist(OWNER_USER_ID, videoLink(3));
    await music().playFromPlaylist(OWNER_USER_ID, waiting.id);
    await expect(titles()).resolves.toEqual(['Song 3', 'Song 2']);
    expect((await music().getQueue(OWNER_USER_ID))[0]).toMatchObject({ requester: { name: 'nine' } });
    const [{ id }] = await music().getQueue(OWNER_USER_ID);
    await music().playFromPlaylist(OWNER_USER_ID, waiting.id);
    expect((await music().getQueue(OWNER_USER_ID))[0].id).toBe(id);
    await music().removeFromPlaylist(OWNER_USER_ID, waiting.id);
    await expect(music().playFromPlaylist(OWNER_USER_ID, waiting.id)).rejects.toThrow('That song is no longer in the playlist.');
  });

  it('go back song by song, and the one it interrupts waits first', async () => {
    await turnOn();
    await expect(music().hasPrevious(OWNER_USER_ID)).resolves.toBe(false);
    await expect(music().previous(OWNER_USER_ID)).rejects.toThrow('There is no previous song.');
    for (const number of [1, 2, 3, 4]) await say(`!sr ${videoLink(number)}`);
    await music().skip(OWNER_USER_ID);
    await music().skip(OWNER_USER_ID);
    // One that could not be played is not a song to go back to.
    await music().finish(OWNER_USER_ID, (await music().getQueue(OWNER_USER_ID))[0].id, { failed: true });
    await expect(titles()).resolves.toEqual(['Song 4']);
    await music().previous(OWNER_USER_ID);
    await expect(titles()).resolves.toEqual(['Song 2', 'Song 4']);
    expect((await music().getQueue(OWNER_USER_ID))[0].requester).toMatchObject({ name: 'Viewer' });
    await music().previous(OWNER_USER_ID);
    await expect(titles()).resolves.toEqual(['Song 1', 'Song 2', 'Song 4']);
    await expect(music().hasPrevious(OWNER_USER_ID)).resolves.toBe(false);
    await music().skip(OWNER_USER_ID);
    await expect(titles()).resolves.toEqual(['Song 2', 'Song 4']);
    await music().previous(OWNER_USER_ID);
    await expect(titles()).resolves.toEqual(['Song 1', 'Song 2', 'Song 4']);
  });

  it('do not go back to the same song that plays, but do when nothing plays', async () => {
    await turnOn();
    for (let turn = 0; turn < 2; turn += 1) {
      await say(`!sr ${videoLink(1)}`);
      await expect(music().hasPrevious(OWNER_USER_ID)).resolves.toBe(false);
      await music().skip(OWNER_USER_ID);
    }
    await expect(music().hasPrevious(OWNER_USER_ID)).resolves.toBe(true);
    await music().previous(OWNER_USER_ID);
    await expect(titles()).resolves.toEqual(['Song 1']);
    await music().saveSettings(OWNER_USER_ID, { enabled: false });
    await expect(music().previous(OWNER_USER_ID)).rejects.toThrow('The music is off.');
  });

  it('go with the account', async () => {
    await turnOn();
    await say(`!sr ${videoLink(1)}`, chatUser({ id: '9', username: 'nine' }));
    await expect(music().getQueue(OWNER_USER_ID)).resolves.toMatchObject([{ requester: { twitchId: '9', name: 'nine' } }]);
    await expect(getBootedRepos().music.getQueue(OWNER_USER_ID + 1)).resolves.toEqual([]);
  });
});

describe('exporting and importing the music', () => {
  const transfer = () => getBootedRepos().dataTransfer;
  const parse = (data: unknown) => channel.services.channels.parseExportedData(JSON.parse(JSON.stringify(data)));

  it('takes settings, commands, and playlist, but neither the queue nor the key', async () => {
    await expect(transfer().exportUserData(OWNER_USER_ID)).resolves.not.toHaveProperty('music');
    await turnOn();
    await music().saveSettings(OWNER_USER_ID, { volume: 20, paused: true, maxDurationSeconds: 600 });
    await music().saveCommand(OWNER_USER_ID, 'request', { enabled: true, allowedRoles: [UserRole.SUBSCRIPTOR] });
    await music().saveShortcut(OWNER_USER_ID, 'currentsong', false);
    await music().setProviderKey(OWNER_USER_ID, 'youtube', 'my-key');
    await music().addToPlaylist(OWNER_USER_ID, videoLink(1));
    await say(`!sr ${videoLink(2)}`, CHAT_USERS.subscriber);
    const data = await transfer().exportUserData(OWNER_USER_ID);
    expect(data.music).toMatchObject({
      settings: { enabled: true, volume: 20, paused: false, maxDurationSeconds: 600 },
      commands: expect.arrayContaining([{ name: 'request', enabled: true, allowedRoles: [UserRole.SUBSCRIPTOR] }]),
      disabledShortcuts: ['currentsong'],
      playlist: [{ provider: 'youtube', trackId: videoId(1), title: 'Song 1', artist: 'Artist' }],
    });
    expect(JSON.stringify(data)).not.toContain('my-key');

    await bootApp();
    channel = createTestChannel();
    await expect(transfer().importUserData(OWNER_USER_ID, parse(data), false)).resolves.toMatchObject({ music: { added: 1, skipped: 0 } });
    await expect(transfer().exportUserData(OWNER_USER_ID)).resolves.toEqual(data);
  });

  it('keeps the music the channel already set up, and only adds songs', async () => {
    await turnOn();
    await music().addToPlaylist(OWNER_USER_ID, videoLink(1));
    const data = await transfer().exportUserData(OWNER_USER_ID);
    await music().saveSettings(OWNER_USER_ID, { volume: 5 });
    await music().addToPlaylist(OWNER_USER_ID, videoLink(2));
    await expect(transfer().importUserData(OWNER_USER_ID, parse(data), false)).resolves.toMatchObject({ music: { added: 0, skipped: 1 } });
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ volume: 5 });
    // A file from before there was music removes nothing.
    await transfer().importUserData(OWNER_USER_ID, parse({ commands: [] }), false);
    await expect(music().getPlaylist(OWNER_USER_ID)).resolves.toHaveLength(2);
    await transfer().importUserData(OWNER_USER_ID, parse(data), true);
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ volume: 50 });
    await expect(music().getPlaylist(OWNER_USER_ID)).resolves.toHaveLength(1);
  });

  it('takes a playlist alone, as the panel exports it, without touching the rest', async () => {
    await music().addToPlaylist(OWNER_USER_ID, videoLink(1));
    const playlist = [1, 2].map((number) => ({ provider: 'youtube', trackId: videoId(number), title: `Song ${number}`, artist: 'Artist' }));
    const before = await music().getSettings(OWNER_USER_ID);
    await transfer().importUserData(OWNER_USER_ID, parse({ music: { commands: [], disabledShortcuts: [], playlist } }), false);
    await expect(music().getPlaylist(OWNER_USER_ID)).resolves.toMatchObject(playlist);
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toEqual(before);
  });

  it('never shares a name: a taken one stays off, and a command that wants one in use is skipped', async () => {
    await turnOn();
    const data = await transfer().exportUserData(OWNER_USER_ID);
    await expect(transfer().importUserData(OWNER_USER_ID, parse({ commands: [{ aliases: ['!sr'], definition: { response: 'x' } }] }), false))
      .resolves.toMatchObject({ commands: { added: 0, skipped: 1 } });

    await bootApp();
    channel = createTestChannel();
    await addCommand('songs');
    await transfer().importUserData(OWNER_USER_ID, parse(data), false);
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ enabled: false });
  });

  it.each([
    [{ settings: { volume: 300 } }],
    [{ settings: { unknown: 1 } }],
    [{ settings: {}, commands: [{ name: 'dance', enabled: true, allowedRoles: [] }] }],
    [{ settings: {}, commands: [], disabledShortcuts: ['nope'] }],
    [{ settings: {}, commands: [], disabledShortcuts: [], playlist: [{ provider: 'youtube', trackId: 'bad id', title: 'x' }] }],
    [{ settings: {}, commands: [], disabledShortcuts: [], playlist: [{ provider: 'other', trackId: videoId(1), title: 'x' }] }],
  ])('refuses a file with wrong music: %j', (broken) => {
    expect(() => parse({ music: broken })).toThrow();
  });
});

describe('a canvas that became smaller', () => {
  it('keeps the saved place of the video, and its export can still be imported', async () => {
    await turnOn();
    await channel.services.overlay.saveSettings(OWNER_USER_ID, { width: 640, height: 360 });
    await expect(music().getSettings(OWNER_USER_ID)).resolves.toMatchObject({ layout: { x: 1400, y: 770, width: 480, height: 270 } });
    await expect(music().saveSettings(OWNER_USER_ID, { volume: 10 })).resolves.toMatchObject({ volume: 10 });
    const data = await getBootedRepos().dataTransfer.exportUserData(OWNER_USER_ID);
    const parsed = channel.services.channels.parseExportedData(JSON.parse(JSON.stringify(data)));
    expect(parsed.music!.settings!.layout).toEqual({ x: 160, y: 90, width: 480, height: 270 });
  });
});

describe('what is counted of the music for the anonymous statistics', () => {
  it('is how many songs and where they came from, and what could not be read: never which', async () => {
    await turnOn();
    const { createServices } = await import('@runge-bot/core/useCases/index');
    const counted: Record<string, number> = {};
    const onMusicUsage = vi.fn((channelId: number, usage: string, count: number) => {
      expect(channelId).toBe(OWNER_USER_ID);
      counted[usage] = (counted[usage] ?? 0) + count;
    });
    const service = createServices(getBootedRepos(), { http: channel.http, onMusicUsage }).music;
    const requester = { twitchId: '1', name: 'viewer' };
    mockSpotify(network, {
      [SPOTIFY_ID]: spotifyTrack('Song', ['Artist'], 200),
      [spotifyId(1)]: spotifyPlaylist([{ title: 'Song', artists: 'Artist' }, { title: 'Nothing like it', artists: 'Nobody' }]),
    });
    network.use(http.post('https://www.youtube.com/youtubei/v1/search', () => HttpResponse.json(searchResults([{ id: videoId(1), title: 'Artist - Song', channel: 'Artist', length: '3:20' }]))));
    await service.request(OWNER_USER_ID, videoLink(2), requester, { limit: 'none' });
    await service.request(OWNER_USER_ID, 'some song', requester, { limit: 'none' });
    await service.addToPlaylist(OWNER_USER_ID, `spotify:track:${SPOTIFY_ID}`);
    // One that was already there is not a song added.
    await expect(service.addToPlaylist(OWNER_USER_ID, videoLink(1))).rejects.toThrow();
    expect(counted).toEqual({ songs_youtube_link: 1, songs_by_name: 1, songs_spotify_link: 1 });

    await service.clearPlaylist(OWNER_USER_ID);
    await service.importSpotifyPlaylist(OWNER_USER_ID, spotifyId(1));
    await service.importPlaylist(OWNER_USER_ID, 'youtube', [videoId(3), videoId(4)]);
    expect(counted).toMatchObject({ playlists_spotify: 1, playlists_youtube: 1, playlist_songs: 4, playlist_songs_added: 3 });

    network.use(
      http.get('https://open.spotify.com/embed/:kind/:id', () => HttpResponse.html('<html>New</html>')),
      http.post('https://www.youtube.com/youtubei/v1/search', () => new HttpResponse(null, { status: 429 })),
    );
    await expect(service.addToPlaylist(OWNER_USER_ID, `spotify:track:${SPOTIFY_ID}`)).rejects.toThrow('Spotify is not answering.');
    await expect(service.addToPlaylist(OWNER_USER_ID, 'another song')).rejects.toThrow('The search is not working now.');
    network.use(http.post('https://www.youtube.com/youtubei/v1/search', () => HttpResponse.json({})));
    await expect(service.addToPlaylist(OWNER_USER_ID, 'another song')).rejects.toThrow('The search is not working now.');
    expect(counted).toMatchObject({ spotify_unreadable: 1, youtube_unanswered: 1, youtube_unreadable: 1, songs_by_name: 1 });
  });
});
