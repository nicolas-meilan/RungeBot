import { normalizeAllowedRoles } from '../actions/userRoles';
import {
  defaultMusicCommandRoles, MUSIC_COMMAND, MUSIC_COMMAND_NAMES, MUSIC_SHORTCUT_NAMES, type MusicCommandName, type MusicShortcutName,
} from '../configuration/musicCommands';
import type { HttpClient } from '../domain/http';
import {
  isMusicError, isSameSong, reachedQueueLimit, MAX_MUSIC_DURATION_SECONDS, MAX_MUSIC_QUEUE, MIN_MUSIC_DURATION_SECONDS, MIN_MUSIC_VIDEO_SIZE, MUSIC_PROVIDER_IDS, MusicError,
  MAX_MUSIC_PLAYLIST, type MusicCommand, type MusicCommandSettings, type MusicImportResult, type MusicLayout, type MusicPlaylistItem, type MusicProviderId, type MusicQueueItem, type MusicQueueLimit,
  type MusicRequester, type MusicUsage, type MusicUsageListener, type MusicSettings, type MusicShortcut, type MusicSong,
} from '../domain/music';
import { DEFAULT_OVERLAY_HEIGHT, DEFAULT_OVERLAY_WIDTH } from '../domain/overlay';
import type { ChatCommandRepository, StreamSummaryRepository, MusicRepository, OverlayRepository } from '../domain/ports';
import { MAX_COMMAND_COOLDOWN_SECONDS } from '../services/commandCooldowns';
import { MUSIC_PROVIDERS, parseSongQuery, type SongQuery } from '../services/music/providers';
import { isSameSongAs, type WantedSong } from '../services/music/songMatch';
import { createSongSearches, type SongSearches } from '../services/music/searches';
import { readSpotifyPlaylist, readSpotifyShortLink, readSpotifyTrack } from '../services/music/spotify';
import { normalizeReactionText } from '../services/reactionMatcher';
import logger from '../utils/logger';

const MAX_PROVIDER_KEY_LENGTH = 200;
/** Songs that played, to go back to. */
const MAX_PLAYED = 50;
/** Searches without a key in a minute, among every channel: nobody can make the bot ask YouTube without end. */
/** Songs of an imported playlist read at the same time. */
const IMPORT_BATCH = 8;
/** Songs of a Spotify playlist looked for at the same time. */
const SPOTIFY_BATCH = 4;

const integerBetween = (value: number, min: number, max: number, message: string): number => {
  if (!Number.isInteger(value) || value < min || value > max) throw new MusicError(message);
  return value;
};

/** The settings that do not depend on the overlay, checked. An import runs it too. */
export const validateMusicSettings = (changes: Partial<MusicSettings>): void => {
  if (changes.volume !== undefined) integerBetween(changes.volume, 0, 100, 'The volume goes from 0 to 100.');
  if (changes.queueLimit !== undefined) integerBetween(changes.queueLimit, 1, MAX_MUSIC_QUEUE, `The queue holds between 1 and ${MAX_MUSIC_QUEUE} songs.`);
  if (changes.userLimit !== undefined) integerBetween(changes.userLimit, 1, MAX_MUSIC_QUEUE, `The songs per person go from 1 to ${MAX_MUSIC_QUEUE}.`);
  if (changes.cooldownSeconds !== undefined) integerBetween(changes.cooldownSeconds, 0, MAX_COMMAND_COOLDOWN_SECONDS, `The cooldown goes from 0 to ${MAX_COMMAND_COOLDOWN_SECONDS} seconds.`);
  const { maxDurationSeconds: longest } = changes;
  if (typeof longest === 'number' && (!Number.isInteger(longest) || longest < MIN_MUSIC_DURATION_SECONDS || longest > MAX_MUSIC_DURATION_SECONDS)) {
    throw new MusicError(`The longest song goes from ${MIN_MUSIC_DURATION_SECONDS} seconds to 24 hours.`);
  }
};

/** The box of the video, whole and inside the canvas. */
export const validateMusicLayout = (layout: MusicLayout, canvas: { width: number; height: number }): void => {
  const { x, y, width, height } = layout;
  if (![x, y, width, height].every(Number.isInteger) || width < MIN_MUSIC_VIDEO_SIZE || height < MIN_MUSIC_VIDEO_SIZE) {
    throw new MusicError(`The video must be at least ${MIN_MUSIC_VIDEO_SIZE} x ${MIN_MUSIC_VIDEO_SIZE}.`);
  }
  if (x < 0 || y < 0 || x + width > canvas.width || y + height > canvas.height) throw new MusicError('The video must fit inside the canvas.');
};

/** The box inside a canvas that may have become smaller since it was saved: moved first, and only then reduced. */
export const fitMusicLayout = ({ x, y, ...size }: MusicLayout, canvas: { width: number; height: number }): MusicLayout => {
  const width = Math.min(size.width, canvas.width);
  const height = Math.min(size.height, canvas.height);
  return { x: Math.min(x, canvas.width - width), y: Math.min(y, canvas.height - height), width, height };
};

/** The names (without !) the music of the channel uses, so no command can have them. None while it is off. */
export const musicReservedNames = async (
  music: Pick<MusicRepository, 'getSettings' | 'getDisabledShortcuts'>, channelId: number,
): Promise<string[]> => {
  if (!(await music.getSettings(channelId)).enabled) return [];
  const disabled = await music.getDisabledShortcuts(channelId);
  return [MUSIC_COMMAND.slice(1), ...MUSIC_SHORTCUT_NAMES.filter((name) => !disabled.includes(name))];
};

/** Song requests: what plays, what waits, and the channel's playlist. The overlay plays what this leaves first in the queue. */
export interface MusicService {
  getSettings: (channelId: number) => Promise<MusicSettings>;
  /**
   * Turning the music on fails while a command of the channel is called !songs; the shortcuts whose name a command
   * has are turned off instead.
   */
  saveSettings: (channelId: number, changes: Partial<MusicSettings>) => Promise<MusicSettings>;
  /** Every command, with what the channel changed or its defaults. */
  getCommands: (channelId: number) => Promise<MusicCommand[]>;
  saveCommand: (channelId: number, name: MusicCommandName, settings: MusicCommandSettings) => Promise<MusicCommand>;
  getShortcuts: (channelId: number) => Promise<MusicShortcut[]>;
  /** Fails to turn it on while a command of the channel has its name. */
  saveShortcut: (channelId: number, name: MusicShortcutName, enabled: boolean) => Promise<void>;
  /** Whether a command of the channel is called !songs, which does not let the music be turned on. */
  isNameTaken: (channelId: number) => boolean;
  /** The channel's own key of a provider, to find songs by name with its official search. */
  hasProviderKey: (channelId: number, provider: MusicProviderId) => Promise<boolean>;
  /** Null removes it. */
  setProviderKey: (channelId: number, provider: MusicProviderId, key: string | null) => Promise<void>;
  /** The first song is playing. */
  getQueue: (channelId: number) => Promise<MusicQueueItem[]>;
  /** Adds a song by link, video ID, or name. Position 0 is the one that plays. `limit` says which limits apply (the user's and the queue's by default). */
  request: (
    channelId: number, input: string, requester: MusicRequester, options?: { limit?: 'user' | 'queue' | 'none' },
  ) => Promise<{ item: MusicQueueItem; position: number }>;
  remove: (channelId: number, itemId: number) => Promise<MusicQueueItem>;
  /** Removes the songs that wait; the one that plays goes on. */
  clearQueue: (channelId: number) => Promise<number>;
  promote: (channelId: number, itemId: number) => Promise<void>;
  /** Ends the song that plays; undefined when there is none. */
  skip: (channelId: number) => Promise<MusicQueueItem | undefined>;
  /** Whether there is a song to go back to. */
  hasPrevious: (channelId: number) => Promise<boolean>;
  /** Goes back to the last song that played. The one that plays waits first. */
  previous: (channelId: number) => Promise<void>;
  /** Ends a song only while it is still the one that plays. One that `failed` is not a song to go back to. */
  finish: (channelId: number, itemId: number, options?: { failed?: boolean }) => Promise<MusicQueueItem | undefined>;
  /** With nothing in the queue, puts a song of the playlist, another than `last` when it can. Whether it did: whoever asked tells the change. */
  fillFromPlaylist: (channelId: number, last?: MusicSong) => Promise<boolean>;
  getPlaylist: (channelId: number) => Promise<MusicPlaylistItem[]>;
  /** Plays a song of the playlist now, instead of the one that plays. The ones that wait go on after it. */
  playFromPlaylist: (channelId: number, itemId: number) => Promise<void>;
  addToPlaylist: (channelId: number, input: string) => Promise<MusicPlaylistItem>;
  /** The songs of a playlist that the panel could not read with the provider's player. */
  readPlaylist: (channelId: number, provider: MusicProviderId, playlistId: string) => Promise<string[]>;
  /** Adds the songs of a playlist of the provider, in its order. The ones that cannot be added are counted, not an error. */
  importPlaylist: (channelId: number, provider: MusicProviderId, trackIds: readonly string[]) => Promise<MusicImportResult>;
  /**
   * Adds the songs of a public Spotify playlist (100 at most), each one found on YouTube. The ones that are not there count as
   * unplayable. One at a time per channel, apart from the limit of searches of the chat.
   */
  importSpotifyPlaylist: (channelId: number, playlistId: string) => Promise<MusicImportResult>;
  /** Saves the song that plays in the playlist. */
  saveCurrent: (channelId: number) => Promise<MusicPlaylistItem>;
  removeFromPlaylist: (channelId: number, itemId: number) => Promise<void>;
  clearPlaylist: (channelId: number) => Promise<number>;
}

/** One for all the services over the same data: the bot's and the panel's count together. */
const searchesByData = new WeakMap<MusicRepository, SongSearches>();

const searchesOf = (music: MusicRepository): SongSearches => {
  const known = searchesByData.get(music);
  if (known) return known;
  const searches = createSongSearches();
  searchesByData.set(music, searches);
  return searches;
};

export const createMusicService = (
  { music, overlay, chatCommands, streamSummary }: {
    music: MusicRepository;
    overlay: Pick<OverlayRepository, 'getSettings'>;
    chatCommands: Pick<ChatCommandRepository, 'getChatCommand'>;
    streamSummary?: Pick<StreamSummaryRepository, 'addSong'>;
  },
  http?: HttpClient,
  random: () => number = Math.random,
  onUsage: MusicUsageListener = () => undefined,
): MusicService => {
  const isTaken = (channelId: number, name: string): boolean => chatCommands.getChatCommand(channelId, name) !== undefined;

  const countFailure = (channelId: number, error: unknown): void => {
    if (isMusicError(error) && error.failure) onUsage(channelId, error.failure, 1);
  };
  /** Counts what could not be read, and fails the same. */
  const countingFailures = async <T>(channelId: number, work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      countFailure(channelId, error);
      throw error;
    }
  };
  const countSong = (channelId: number, input: string): void => {
    const usages: Partial<Record<SongQuery['kind'], MusicUsage>> = { track: 'songs_youtube_link', spotify: 'songs_spotify_link', name: 'songs_by_name' };
    const usage = usages[parseSongQuery(input).kind];
    if (usage) onUsage(channelId, usage, 1);
  };
  const countPlaylist = (channelId: number, usage: 'playlists_youtube' | 'playlists_spotify', songs: number, { added }: MusicImportResult): void => {
    onUsage(channelId, usage, 1);
    onUsage(channelId, 'playlist_songs', songs);
    onUsage(channelId, 'playlist_songs_added', added);
  };

  const importingSpotify = new Set<number>();

  /** With the channel's own key, and without it when there is none or its search fails: its limit of the day, a key that no longer works. */
  const searchTracks = async (http: HttpClient, channelId: number, provider: MusicProviderId, name: string): Promise<string[]> => {
    const key = await music.getProviderKey(channelId, provider);
    if (key) {
      try {
        return await searchesOf(music).remember(`search:${provider}:${name.toLowerCase()}`, () => MUSIC_PROVIDERS[provider].search(http, name, key));
      } catch (error) {
        if (!isMusicError(error)) throw error;
        logger.warn(`Song search with the channel's key failed: ${error.message}`);
      }
    }
    const searches = searchesOf(music);
    return searches.remember(`search:${provider}:${name.toLowerCase()}`, () => {
      searches.count(channelId);
      return MUSIC_PROVIDERS[provider].search(http, name);
    });
  };

  /** The first song that can be played among the ones each provider finds. */
  const readFirst = async (http: HttpClient, find: (provider: MusicProviderId) => Promise<string[]>, notFound: MusicError): Promise<MusicSong> => {
    for (const provider of MUSIC_PROVIDER_IDS) {
      for (const trackId of await find(provider)) {
        try {
          return await MUSIC_PROVIDERS[provider].read(http, trackId);
        } catch (error) {
          if (!isMusicError(error) || error.temporary) throw error;
        }
      }
    }
    throw notFound;
  };

  /** The best song for a name, of the first provider that finds one. The ones that cannot be played are left for the next. */
  const searchSong = (http: HttpClient, channelId: number, name: string): Promise<MusicSong> => (
    readFirst(http, (provider) => searchTracks(http, channelId, provider, name), new MusicError('No song was found with that name.'))
  );

  /** A song of Spotify in the providers. */
  const matchSong = (http: HttpClient, wanted: WantedSong): Promise<MusicSong> => (
    readFirst(http, (provider) => MUSIC_PROVIDERS[provider].match(http, wanted), new MusicError('That song was not found. Try another link.'))
  );

  const readSpotify = async (channelId: number, link: Extract<SongQuery, { kind: 'spotify' }>['link']): Promise<WantedSong | undefined> => {
    if (!http) throw new Error('The music service has no HTTP client.');
    // It counts as a search, which nearly always comes after it.
    searchesOf(music).count(channelId);
    const found = link.kind === 'short' ? await readSpotifyShortLink(http, link.code) : link;
    return found.kind === 'track' ? readSpotifyTrack(http, found.id) : undefined;
  };

  /** What was written, with the link of Spotify already read: it is compared with the playlist and then looked for. */
  type Query = Exclude<SongQuery, { kind: 'spotify' }> | { kind: 'wanted'; song: WantedSong };
  const readQuery = async (channelId: number, input: string): Promise<Query> => {
    const query = parseSongQuery(input);
    if (query.kind !== 'spotify') return query;
    const song = await readSpotify(channelId, query.link);
    return song ? { kind: 'wanted', song } : { kind: 'unsupported-link' };
  };

  const findSong = async (channelId: number, query: Query): Promise<MusicSong> => {
    if (!http) throw new Error('The music service has no HTTP client.');
    if (query.kind === 'unsupported-link') throw new MusicError('Only links of a song on YouTube or Spotify work.');
    if (query.kind === 'wanted') return matchSong(http, query.song);
    if (query.kind === 'name') {
      if (!query.name) throw new MusicError('Write the name of a song, or its YouTube or Spotify link, after the command.');
      return searchSong(http, channelId, query.name);
    }
    try {
      return await MUSIC_PROVIDERS[query.provider].read(http, query.trackId);
    } catch (error) {
      if (!query.bare || !isMusicError(error)) throw error;
      return searchSong(http, channelId, query.trackId);
    }
  };

  /** A song of the playlist, by its link or by a part of its title. */
  const findInPlaylist = async (channelId: number, input: string, query: Query): Promise<MusicSong> => {
    const playlist = await music.getPlaylist(channelId);
    const name = input.trim().toLowerCase();
    const found = (query.kind === 'track' ? playlist.find((song) => isSameSong(song, query)) : undefined)
      ?? (query.kind === 'wanted' ? playlist.find((song) => isSameSongAs(query.song, song)) : undefined)
      ?? (name ? playlist.find(({ title }) => title.toLowerCase().includes(name)) : undefined);
    if (!found) throw new MusicError('Only the songs of the playlist can be requested.');
    return found;
  };

  /**
   * A song of the playlist that is surely the one of a name: its whole title, or two words or more that its title and artist
   * have. A single word is too little: another song may be meant.
   */
  const findNamed = async (channelId: number, query: Query): Promise<MusicSong | undefined> => {
    if (query.kind === 'wanted') return (await music.getPlaylist(channelId)).find((song) => isSameSongAs(query.song, song));
    if (query.kind !== 'name') return undefined;
    const wordsOf = (text: string): string[] => normalizeReactionText(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const words = wordsOf(query.name);
    if (!words.length) return undefined;
    const playlist = await music.getPlaylist(channelId);
    return playlist.find(({ title }) => wordsOf(title).join(' ') === words.join(' '))
      ?? (words.length > 1 ? playlist.find(({ title, artist }) => {
        const own = new Set(wordsOf(`${title} ${artist}`));
        return words.every((word) => own.has(word));
      }) : undefined);
  };

  const addToPlaylist = async (channelId: number, song: MusicSong): Promise<MusicPlaylistItem> => {
    const added = await music.addToPlaylist(channelId, song);
    if (!added) throw new MusicError(`"${song.title}" is already in the playlist.`);
    return added;
  };

  const readPlaylist: MusicService['readPlaylist'] = async (channelId, provider, playlistId) => {
    if (!http) throw new Error('The music service has no HTTP client.');
    return countingFailures(channelId, () => MUSIC_PROVIDERS[provider].readPlaylist(http, playlistId));
  };

  const importPlaylist = async (channelId: number, provider: MusicProviderId, trackIds: readonly string[]): Promise<MusicImportResult> => {
    if (!http) throw new Error('The music service has no HTTP client.');
    const songs = [...new Set(trackIds)];
    if (songs.length > MAX_MUSIC_PLAYLIST || !songs.every(MUSIC_PROVIDERS[provider].isTrackId)) throw new MusicError('That is not a playlist.');
    const playlist = await music.getPlaylist(channelId);
    const missing = songs.filter((trackId) => !playlist.some((song) => isSameSong(song, { provider, trackId })));
    const result: MusicImportResult = { added: 0, repeated: trackIds.length - missing.length, unplayable: 0, noRoom: 0, failed: 0 };
    let room = MAX_MUSIC_PLAYLIST - playlist.length;
    let next = 0;
    // When the provider stops answering the rest is not tried: each song would wait for its timeout.
    while (next < missing.length && room > 0 && result.failed < IMPORT_BATCH) {
      const batch = missing.slice(next, next + Math.min(IMPORT_BATCH, room));
      next += batch.length;
      const read = await Promise.allSettled(batch.map((trackId) => MUSIC_PROVIDERS[provider].read(http, trackId)));
      for (const song of read) {
        if (song.status === 'fulfilled') {
          if (await music.addToPlaylist(channelId, song.value)) {
            result.added += 1;
            room -= 1;
          } else result.repeated += 1;
        } else if (!isMusicError(song.reason)) throw song.reason;
        else if (song.reason.temporary) {
          countFailure(channelId, song.reason);
          result.failed += 1;
        }
        else result.unplayable += 1;
      }
    }
    result[room > 0 ? 'failed' : 'noRoom'] += missing.length - next;
    countPlaylist(channelId, 'playlists_youtube', trackIds.length, result);
    return result;
  };

  const importSpotifyPlaylist = async (channelId: number, playlistId: string): Promise<MusicImportResult> => {
    if (!http) throw new Error('The music service has no HTTP client.');
    if (importingSpotify.has(channelId)) throw new MusicError('Another Spotify playlist is being added. Wait for it to finish.');
    importingSpotify.add(channelId);
    try {
      const wanted = await countingFailures(channelId, () => readSpotifyPlaylist(http, playlistId));
      const playlist = await music.getPlaylist(channelId);
      // The ones it has are not looked for again, whatever their video is.
      const songs = wanted.filter((song) => !playlist.some((saved) => isSameSongAs(song, saved)));
      const result: MusicImportResult = { added: 0, repeated: wanted.length - songs.length, unplayable: 0, noRoom: 0, failed: 0 };
      let room = MAX_MUSIC_PLAYLIST - playlist.length;
      let next = 0;
      // As in the other import, the rest is not tried when YouTube stops answering.
      while (next < songs.length && room > 0 && result.failed < SPOTIFY_BATCH) {
        const batch = songs.slice(next, next + Math.min(SPOTIFY_BATCH, room));
        next += batch.length;
        for (const found of await Promise.allSettled(batch.map((song) => matchSong(http, song)))) {
          if (found.status === 'fulfilled') {
            if (await music.addToPlaylist(channelId, found.value)) {
              result.added += 1;
              room -= 1;
            } else result.repeated += 1;
          } else if (!isMusicError(found.reason)) throw found.reason;
          else if (found.reason.temporary) {
            countFailure(channelId, found.reason);
            result.failed += 1;
          }
          else result.unplayable += 1;
        }
      }
      result[room > 0 ? 'failed' : 'noRoom'] += songs.length - next;
      countPlaylist(channelId, 'playlists_spotify', wanted.length, result);
      return result;
    } finally {
      importingSpotify.delete(channelId);
    }
  };

  const rememberPlayed = (channelId: number, song: MusicQueueItem | undefined): void => {
    if (song) music.setPlayed(channelId, [song, ...music.getPlayed(channelId)].slice(0, MAX_PLAYED));
  };

  /** Where the song to go back to is among the ones that played: the last one that is not the one that plays. */
  const findPrevious = async (channelId: number): Promise<number> => {
    const [current] = await music.getQueue(channelId);
    return music.getPlayed(channelId).findIndex((song) => !current || !isSameSong(song, current));
  };

  const finish: MusicService['finish'] = async (channelId, itemId, { failed = false } = {}) => {
    const [current] = await music.getQueue(channelId);
    const finished = current?.id === itemId ? await music.removeFromQueue(channelId, itemId) : undefined;
    if (!failed) rememberPlayed(channelId, finished);
    return finished;
  };

  const getCommands = async (channelId: number): Promise<MusicCommand[]> => {
    const changed = await music.getCommands(channelId);
    return MUSIC_COMMAND_NAMES.map((name) => ({
      name, ...(changed.get(name) ?? { enabled: true, allowedRoles: defaultMusicCommandRoles(name) }),
    }));
  };

  return {
    getSettings: (channelId) => music.getSettings(channelId),
    saveSettings: async (channelId, changes) => {
      validateMusicSettings(changes);
      if (changes.layout) {
        const canvas = await overlay.getSettings(channelId) ?? { width: DEFAULT_OVERLAY_WIDTH, height: DEFAULT_OVERLAY_HEIGHT };
        validateMusicLayout(changes.layout, canvas);
      }
      if (changes.enabled) {
        if (isTaken(channelId, MUSIC_COMMAND)) throw new MusicError(`A command of the channel is called ${MUSIC_COMMAND}. Rename it to turn the music on.`);
        for (const name of MUSIC_SHORTCUT_NAMES) if (isTaken(channelId, name)) await music.saveShortcut(channelId, name, false);
      }
      await music.saveSettings(channelId, changes.exemptRoles ? { ...changes, exemptRoles: normalizeAllowedRoles(changes.exemptRoles) } : changes);
      return music.getSettings(channelId);
    },
    getCommands,
    saveCommand: async (channelId, name, { enabled, allowedRoles }) => {
      const command = { enabled, allowedRoles: normalizeAllowedRoles(allowedRoles) };
      await music.saveCommand(channelId, name, command);
      return { name, ...command };
    },
    getShortcuts: async (channelId) => {
      const disabled = await music.getDisabledShortcuts(channelId);
      return MUSIC_SHORTCUT_NAMES.map((name) => {
        const taken = isTaken(channelId, name);
        return { name, enabled: !taken && !disabled.includes(name), taken };
      });
    },
    saveShortcut: async (channelId, name, enabled) => {
      if (enabled && isTaken(channelId, name)) throw new MusicError(`A command of the channel is called !${name}. Rename it to turn this one on.`);
      await music.saveShortcut(channelId, name, enabled);
    },
    isNameTaken: (channelId) => isTaken(channelId, MUSIC_COMMAND),
    hasProviderKey: async (channelId, provider) => (await music.getProviderKey(channelId, provider)) !== undefined,
    setProviderKey: async (channelId, provider, raw) => {
      const key = raw?.trim() ?? null;
      if (key !== null && (!/^[\x21-\x7e]+$/.test(key) || key.length > MAX_PROVIDER_KEY_LENGTH)) throw new MusicError('That is not an API key.');
      await music.setProviderKey(channelId, provider, key);
    },
    getQueue: (channelId) => music.getQueue(channelId),
    request: async (channelId, input, requester, { limit = 'user' } = {}) => {
      const settings = await music.getSettings(channelId);
      const limits = { queue: limit === 'none' ? MAX_MUSIC_QUEUE : settings.queueLimit, ...(limit === 'user' ? { user: settings.userLimit } : {}) };
      const limitError = (reached: MusicQueueLimit): MusicError => (reached === 'queue-full'
        ? new MusicError('The queue is full.')
        : new MusicError(`You already have ${settings.userLimit} ${settings.userLimit === 1 ? 'song' : 'songs'} waiting.`));
      // Before searching: who has no room left cannot make the bot ask YouTube over and over.
      const reached = ['name', 'spotify'].includes(parseSongQuery(input).kind) && reachedQueueLimit(await music.getQueue(channelId), requester, limits);
      if (reached) throw limitError(reached);
      const song = await countingFailures(channelId, async () => {
        const query = await readQuery(channelId, input);
        return settings.playlistOnly && limit !== 'none'
          ? findInPlaylist(channelId, input, query)
          : await findNamed(channelId, query) ?? findSong(channelId, query);
      });
      const added = await music.addToQueue(channelId, song, requester, limits);
      if (added === 'queue-full' || added === 'user-limit') throw limitError(added);
      if (added === 'repeated') throw new MusicError(`"${song.title}" is already in the queue.`);
      countSong(channelId, input);
      // The summary of the stream is never a reason to fail a request.
      if (requester.twitchId) await streamSummary?.addSong(channelId, { twitchId: requester.twitchId, name: requester.name })
        .catch((error: unknown) => logger.error('Could not count the song for the stream summary:', error));
      return added;
    },
    remove: async (channelId, itemId) => {
      const removed = await music.removeFromQueue(channelId, itemId);
      if (!removed) throw new MusicError('That song is no longer in the queue.');
      return removed;
    },
    clearQueue: (channelId) => music.clearQueue(channelId),
    promote: async (channelId, itemId) => {
      if (!await music.promoteInQueue(channelId, itemId)) throw new MusicError('That song is no longer waiting.');
    },
    skip: async (channelId) => {
      const [current] = await music.getQueue(channelId);
      return current && finish(channelId, current.id);
    },
    hasPrevious: async (channelId) => await findPrevious(channelId) >= 0,
    previous: async (channelId) => {
      if (!(await music.getSettings(channelId)).enabled) throw new MusicError('The music is off.');
      const index = await findPrevious(channelId);
      if (index < 0) throw new MusicError('There is no previous song.');
      const played = music.getPlayed(channelId);
      music.setPlayed(channelId, played.slice(index + 1));
      await music.playNow(channelId, played[index], { keepCurrent: true });
    },
    finish,
    fillFromPlaylist: async (channelId, last) => {
      const { enabled, playlistEnabled } = await music.getSettings(channelId);
      if (!enabled || !playlistEnabled || (await music.getQueue(channelId)).length) return false;
      const playlist = await music.getPlaylist(channelId);
      const others = playlist.filter((song) => !last || !isSameSong(song, last));
      const songs = others.length ? others : playlist;
      const song = songs[Math.floor(random() * songs.length)];
      return song ? music.addToEmptyQueue(channelId, song) : false;
    },
    getPlaylist: (channelId) => music.getPlaylist(channelId),
    playFromPlaylist: async (channelId, itemId) => {
      const { enabled, paused } = await music.getSettings(channelId);
      if (!enabled) throw new MusicError('The music is off.');
      const song = (await music.getPlaylist(channelId)).find(({ id }) => id === itemId);
      if (!song) throw new MusicError('That song is no longer in the playlist.');
      rememberPlayed(channelId, await music.playNow(channelId, song));
      if (paused) await music.saveSettings(channelId, { paused: false });
    },
    addToPlaylist: async (channelId, input) => {
      const song = await countingFailures(channelId, async () => findSong(channelId, await readQuery(channelId, input)));
      const added = await addToPlaylist(channelId, song);
      countSong(channelId, input);
      return added;
    },
    readPlaylist,
    importPlaylist,
    importSpotifyPlaylist,
    saveCurrent: async (channelId) => {
      const [current] = await music.getQueue(channelId);
      if (!current) throw new MusicError('No song is playing.');
      return addToPlaylist(channelId, current);
    },
    removeFromPlaylist: async (channelId, itemId) => {
      if (!await music.removeFromPlaylist(channelId, itemId)) throw new MusicError('That song is no longer in the playlist.');
    },
    clearPlaylist: (channelId) => music.clearPlaylist(channelId),
  };
};
