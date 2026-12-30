import { UserRole, type AllowedRoles } from '../actions/userRoles';
import type { MusicCommandName, MusicShortcutName } from '../configuration/musicCommands';

/** Why a page of songs could not be read: the service did not answer, or it answered something that was not understood. */
export type MusicReadFailure = `${'youtube' | 'spotify'}_${'unanswered' | 'unreadable'}`;

/** What is counted of the music, for the anonymous statistics: only how many, never which songs or whose. */
export type MusicUsage =
  /** Songs added, by where they came from. */
  | 'songs_youtube_link' | 'songs_spotify_link' | 'songs_by_name'
  /** Playlists added, and how many of their songs were (`playlist_songs_added` of `playlist_songs`). */
  | 'playlists_youtube' | 'playlists_spotify' | 'playlist_songs' | 'playlist_songs_added'
  | MusicReadFailure;
export type MusicUsageListener = (channelId: number, usage: MusicUsage, count: number) => void;

/** A user-facing music error: the chat and the panel show its message. */
export class MusicError extends Error {
  /** `temporary`: the provider did not answer, so the song may be fine. */
  constructor(message: string, public readonly temporary = false, public readonly failure?: MusicReadFailure) {
    super(message);
    this.name = 'MusicError';
  }
}

/** Recognized by name, so it works across module instances (tests reset modules). */
export const isMusicError = (error: unknown): error is MusicError => error instanceof Error && error.name === 'MusicError';

/** YouTube does not allow a smaller player. */
export const MIN_MUSIC_VIDEO_SIZE = 200;
export const MAX_MUSIC_QUEUE = 100;
export const MAX_MUSIC_PLAYLIST = 1_000;
export const MIN_MUSIC_DURATION_SECONDS = 30;
export const MAX_MUSIC_DURATION_SECONDS = 86_400;

/** Where songs come from. A new one needs its MusicProvider (services/music/providers.ts) and something that plays it. */
export const MUSIC_PROVIDER_IDS = ['youtube'] as const;
export type MusicProviderId = typeof MUSIC_PROVIDER_IDS[number];

export const isMusicProviderId = (value: unknown): value is MusicProviderId => (
  (MUSIC_PROVIDER_IDS as readonly unknown[]).includes(value)
);

export interface MusicSong {
  provider: MusicProviderId;
  /** The song's ID in its provider: on YouTube, the video's. */
  trackId: string;
  title: string;
  /** Who made it: on YouTube, the channel's name. */
  artist: string;
}

export const isSameSong = (a: Pick<MusicSong, 'provider' | 'trackId'>, b: Pick<MusicSong, 'provider' | 'trackId'>): boolean => (
  a.provider === b.provider && a.trackId === b.trackId
);

/** Whoever asked for a song: their Twitch ID, or null when it was added from the panel. */
export interface MusicRequester {
  twitchId: string | null;
  name: string;
}

export interface MusicQueueItem extends MusicSong {
  id: number;
  /** Null when the song came from the playlist, because nobody asked for another. */
  requester: MusicRequester | null;
}

export interface MusicPlaylistItem extends MusicSong {
  id: number;
}

/** What happened with each song of a playlist that was imported. */
export interface MusicImportResult {
  added: number;
  /** Already in the channel's playlist. */
  repeated: number;
  /** Deleted, private, or not playable outside its provider. */
  unplayable: number;
  /** The channel's playlist is full. */
  noRoom: number;
  /** The provider stopped answering. */
  failed: number;
}

/** The box of the video on the canvas of the overlay. */
export interface MusicLayout {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MusicSettings {
  enabled: boolean;
  /** Off: the overlay plays the song without showing the video. */
  videoVisible: boolean;
  /** On: the music plays in a source of its own, so the streaming program can handle its sound apart. */
  separateSource: boolean;
  layout: MusicLayout;
  /** 0 to 100. */
  volume: number;
  paused: boolean;
  /** Songs waiting at most, without the one that plays. */
  queueLimit: number;
  /** Songs of one person waiting at most. */
  userLimit: number;
  /** Who does not have `userLimit`; the broadcaster never does. */
  exemptRoles: AllowedRoles;
  /** Longer songs are skipped; null: any length. */
  maxDurationSeconds: number | null;
  /** Plays the playlist when no request is waiting. */
  playlistEnabled: boolean;
  /** Only the songs of the playlist can be requested. */
  playlistOnly: boolean;
  /** What each person waits between two music commands, whichever they are; 0: nothing. Moderators and the broadcaster never wait. */
  cooldownSeconds: number;
}

/** Like the defaults of the database (migrations 031 and 032). */
export const DEFAULT_MUSIC_SETTINGS: MusicSettings = {
  enabled: false,
  videoVisible: true,
  separateSource: false,
  layout: { x: 1400, y: 770, width: 480, height: 270 },
  volume: 50,
  paused: false,
  queueLimit: 20,
  userLimit: 3,
  exemptRoles: [UserRole.MOD],
  maxDurationSeconds: null,
  playlistEnabled: true,
  playlistOnly: false,
  cooldownSeconds: 1,
};

export interface MusicCommandSettings {
  enabled: boolean;
  allowedRoles: AllowedRoles;
}

export interface MusicCommand extends MusicCommandSettings {
  name: MusicCommandName;
}

/** `!sr` or `!currentsong`: whoever can use the command it runs can use it. */
export interface MusicShortcut {
  name: MusicShortcutName;
  enabled: boolean;
  /** A command of the channel has this name, so it cannot be turned on. */
  taken: boolean;
}

/** Why a song did not enter the queue. */
export type MusicQueueRejection = MusicQueueLimit | 'repeated';

export type MusicQueueLimit = 'queue-full' | 'user-limit';

/** The limit someone reached in a queue, in its order: the song that plays does not count. */
export const reachedQueueLimit = (
  queue: readonly MusicQueueItem[], requester: MusicRequester, limits: { queue?: number; user?: number },
): MusicQueueLimit | undefined => {
  const waiting = queue.slice(1);
  if (limits.queue !== undefined && waiting.length >= limits.queue) return 'queue-full';
  const own = waiting.filter((item) => item.requester && item.requester.twitchId === requester.twitchId).length;
  return limits.user !== undefined && own >= limits.user ? 'user-limit' : undefined;
};
