import { z } from 'zod';
import { overlayElementLayoutSchema } from './overlay';

/*
 * Song requests: the panel API (/api/channels/:channelId/music/...) and the messages between the server and the
 * overlay page that plays the songs. The core checks the rules; these schemas check shapes.
 */

/** Where songs come from; the same as the core's MUSIC_PROVIDER_IDS. */
export const musicProviderSchema = z.enum(['youtube']);
export type MusicProviderId = z.infer<typeof musicProviderSchema>;

export const musicSongSchema = z.object({
  id: z.number().int(),
  provider: musicProviderSchema,
  /** The song's ID in its provider: on YouTube, the video's. */
  trackId: z.string(),
  title: z.string(),
  artist: z.string(),
});
export type MusicSong = z.infer<typeof musicSongSchema>;

export const musicQueueItemSchema = musicSongSchema.extend({
  /** Who asked for it; null when it came from the playlist. */
  requestedBy: z.string().nullable(),
});
export type MusicQueueItem = z.infer<typeof musicQueueItemSchema>;

const allowedRolesSchema = z.array(z.enum(['BASIC', 'SUBSCRIPTOR', 'VIP', 'MOD', 'BOT'])).max(5);

export const musicSettingsSchema = z.object({
  enabled: z.boolean(),
  videoVisible: z.boolean(),
  separateSource: z.boolean(),
  layout: overlayElementLayoutSchema,
  volume: z.number().int(),
  paused: z.boolean(),
  queueLimit: z.number().int(),
  userLimit: z.number().int(),
  /** The roles without the limit per person, as the ones of a command: [BASIC] is everyone, [] only the broadcaster. */
  exemptRoles: allowedRolesSchema,
  maxDurationSeconds: z.number().int().nullable(),
  playlistEnabled: z.boolean(),
  playlistOnly: z.boolean(),
  /** What each person waits between two music commands; 0: nothing. */
  cooldownSeconds: z.number().int(),
});
export type MusicSettings = z.infer<typeof musicSettingsSchema>;

export const musicCommandSchema = z.object({
  name: z.string(),
  enabled: z.boolean(),
  /** Like the roles of a stored command: [BASIC] is everyone, [] only the broadcaster. */
  allowedRoles: z.array(z.string()),
});
export type MusicCommand = z.infer<typeof musicCommandSchema>;

export const musicShortcutSchema = z.object({
  name: z.string(),
  enabled: z.boolean(),
  /** A command of the channel has this name: it has to be renamed to turn the shortcut on. */
  taken: z.boolean(),
});
export type MusicShortcut = z.infer<typeof musicShortcutSchema>;

/** GET /music */
export const musicStateSchema = z.object({
  settings: musicSettingsSchema,
  commands: z.array(musicCommandSchema),
  shortcuts: z.array(musicShortcutSchema),
  /** A command of the channel is called !songs: the music cannot be turned on until it is renamed. */
  nameTaken: z.boolean(),
  /** Whether the channel saved its key of each provider, to find songs by name; the key itself is never sent. */
  providers: z.array(z.object({ id: musicProviderSchema, hasKey: z.boolean() })),
  /** The first song is playing. */
  queue: z.array(musicQueueItemSchema),
  /** A song played before this one, to go back to. */
  hasPrevious: z.boolean(),
  /** The overlay that plays the songs is open: the one of the alerts, or the music's own (separateSource). */
  playerConnected: z.boolean(),
  /** The overlay of the alerts is open. */
  overlayConnected: z.boolean(),
  /** The music sounds in RungeBot, not in the overlay: `playerConnected` is then of that player. */
  listening: z.boolean(),
});
export type MusicState = z.infer<typeof musicStateSchema>;

/** PUT /music/listen: hear the music in RungeBot instead of the overlay, until it is turned off or the channel goes live. */
export const musicListenInputSchema = z.object({ on: z.boolean() }).strict();
export type MusicListenInput = z.infer<typeof musicListenInputSchema>;
/** Its answer: the page that plays it, or null when it was turned off. */
export const musicListenSchema = z.object({ url: z.url().nullable() });
export type MusicListen = z.infer<typeof musicListenSchema>;

/** PUT /music/settings: only what changes. */
export const musicSettingsChangesSchema = musicSettingsSchema.omit({ volume: true, paused: true }).partial().strict();
export type MusicSettingsChanges = z.infer<typeof musicSettingsChangesSchema>;

/** PUT /music/commands/:name */
export const musicCommandInputSchema = z.object({
  enabled: z.boolean(),
  allowedRoles: allowedRolesSchema,
}).strict();
export type MusicCommandInput = z.infer<typeof musicCommandInputSchema>;

/** PUT /music/shortcuts/:name */
export const musicShortcutInputSchema = z.object({ enabled: z.boolean() }).strict();
export type MusicShortcutInput = z.infer<typeof musicShortcutInputSchema>;

/** POST /music/queue and POST /music/playlist: a link, a video ID, or a name (with a key). */
export const musicRequestSchema = z.object({ song: z.string().trim().min(1).max(500) }).strict();
export type MusicRequest = z.infer<typeof musicRequestSchema>;

/** Songs of a playlist imported at once; the same as the core's MAX_MUSIC_PLAYLIST. */
export const MAX_MUSIC_IMPORT = 1_000;

/**
 * POST /music/playlist/import: the songs of a playlist, which the panel reads with the provider's own player, without any key,
 * or the playlist when that player does not give them all, for the server to read it. One of Spotify is always read by the server,
 * which finds its songs on YouTube.
 */
export const musicImportSchema = z.union([
  z.object({ provider: musicProviderSchema, trackIds: z.array(z.string().min(1).max(100)).min(1).max(MAX_MUSIC_IMPORT) }).strict(),
  z.object({ provider: musicProviderSchema, playlistId: z.string().min(1).max(100) }).strict(),
  z.object({ spotifyPlaylistId: z.string().regex(/^[A-Za-z0-9]{22}$/) }).strict(),
]);
export type MusicImport = z.infer<typeof musicImportSchema>;

export const musicImportResultSchema = z.object({
  added: z.number().int(),
  repeated: z.number().int(),
  /** Deleted, private, or not playable outside the provider. */
  unplayable: z.number().int(),
  noRoom: z.number().int(),
  /** The provider stopped answering. */
  failed: z.number().int(),
});
export type MusicImportResult = z.infer<typeof musicImportResultSchema>;

/** POST /music/player */
export const musicPlayerActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['play', 'pause', 'skip', 'previous']) }).strict(),
  z.object({ action: z.literal('volume'), volume: z.number().int() }).strict(),
]);
export type MusicPlayerAction = z.infer<typeof musicPlayerActionSchema>;

/** PUT /music/providers/:provider/key */
export const musicProviderKeySchema = z.object({ key: z.string().trim().min(1).max(200) }).strict();
export type MusicProviderKey = z.infer<typeof musicProviderKeySchema>;

export const musicPlaylistSchema = z.array(musicSongSchema);
export type MusicPlaylist = z.infer<typeof musicPlaylistSchema>;

/** What the server sends to each open overlay: everything it has to do, whole every time. */
export interface MusicPlayerMessage {
  type: 'MUSIC_STATE';
  /** Null: this overlay plays nothing (the music is off, nothing waits, or another source of the channel plays). */
  song: { id: number; provider: MusicProviderId; trackId: string; startSeconds: number } | null;
  paused: boolean;
  volume: number;
  visible: boolean;
  layout: { x: number; y: number; width: number; height: number };
}

const itemId = z.number().int().positive();
const seconds = z.number().min(0).max(1_000_000);

/** What the overlay page tells the server. */
export const musicOverlayMessageSchema = z.discriminatedUnion('type', [
  /** Sent when it connects, and when OBS shows or hides its source. */
  z.object({ type: z.literal('MUSIC_READY'), active: z.boolean() }),
  z.object({ type: z.literal('MUSIC_STARTED'), id: itemId, duration: seconds, live: z.boolean() }),
  z.object({ type: z.literal('MUSIC_PROGRESS'), id: itemId, seconds }),
  z.object({ type: z.literal('MUSIC_ENDED'), id: itemId }),
  /** The song cannot be played: the error code of its provider's player. */
  z.object({ type: z.literal('MUSIC_ERROR'), id: itemId, code: z.number().int() }),
  /** The browser does not let this page play sound without a click (a normal browser, not OBS). */
  z.object({ type: z.literal('MUSIC_BLOCKED') }),
]);
export type MusicOverlayMessage = z.infer<typeof musicOverlayMessageSchema>;
