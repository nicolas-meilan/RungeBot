import type { DiscordConfig } from './discord';
import type { UserRole } from '../actions/userRoles';
import type { ChatEventSourceType } from '../configuration/chatEvents';
import type { ChatCommandDefinition } from '../services/chatCommandExecutor';
import type { MusicShortcutName } from '../configuration/musicCommands';
import type { MusicCommand, MusicSettings, MusicSong } from './music';
import type { OverlayElementType, OverlayMediaType } from './overlay';
import type { StoredChannelSettings } from './settings';

type DefaultValues = Record<string, string | string[]>;

export type ExportedCommandDefault = {
  targetField: string;
  lookupValues: string[];
  values: DefaultValues;
};

export type ExportedCommand = {
  aliases: string[];
  description: string;
  /** Absent: everyone. Empty: only the broadcaster. */
  allowedRoles?: UserRole[];
  /** Older exports: a single role, imported as that role alone. Read on import, never written. */
  requiredRole?: UserRole;
  isSubcommand?: boolean;
  /** Absent when it is 0, and in the export of a single item. */
  counter?: number;
  definition: ChatCommandDefinition;
  defaults?: ExportedCommandDefault[];
};

export type ExportedEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
  discord?: DiscordConfig;
  cooldownSeconds?: number;
};

export type ExportedReaction = {
  phrases: string[];
  action: string;
  description: string;
  cooldownSeconds: number;
};

export type ExportedTimer = {
  name: string;
  intervalMinutes: number;
  minChatLines: number;
  action: string;
  description: string;
};

export type ExportedList = {
  name: string;
  isAvailable: boolean;
  expireAfterMinutes?: number;
  onExpire?: string;
  items: Record<string, unknown>[];
};

/** A trigger in a file: commands by one of their aliases (IDs are internal to each database). */
export type ExportedOverlayTriggerRef =
  | { sourceType: 'command' | 'builtin'; command: string }
  | { sourceType: 'eventsub' | 'powerup'; eventKey: string };

export type ExportedOverlayElement = {
  type: OverlayElementType;
  durationSeconds: number;
  delaySeconds?: number;
  config: Record<string, unknown>;
  /** SHA-256 of the file, listed in `overlay.assets`. */
  asset?: string;
};

export type ExportedOverlayTrigger = ExportedOverlayTriggerRef & {
  enabled: boolean;
  /** Omitted when the trigger has no cooldown. */
  cooldownSeconds?: number;
  /** Omitted when its alerts show at once. */
  queued?: boolean;
  elements: ExportedOverlayElement[];
};

export type ExportedOverlayAsset = {
  sha256: string;
  originalName: string;
  mediaType: OverlayMediaType;
  sizeBytes: number;
};

/** The overlay without its token. The files travel next to the data (export archives). */
export type ExportedOverlay = {
  width: number;
  height: number;
  triggers: ExportedOverlayTrigger[];
  assets: ExportedOverlayAsset[];
};

/** Song requests, without the queue (it is of the moment) or the YouTube key (it is a secret). */
export type ExportedMusic = {
  /** Missing when only the playlist was exported. */
  settings?: MusicSettings;
  /** Only the commands the channel changed. */
  commands: MusicCommand[];
  /** `sr` and `currentsong`, when they are off. */
  disabledShortcuts: MusicShortcutName[];
  playlist: MusicSong[];
};

/**
 * Everything a broadcaster configured: users, permission roles, tokens, and VIPs are not included.
 * Settings hold only what the channel changed; a forced import restores the defaults of the rest.
 */
export type ExportedData = {
  settings?: StoredChannelSettings;
  commands: ExportedCommand[];
  reactions: ExportedReaction[];
  events: ExportedEvent[];
  timers: ExportedTimer[];
  lists: ExportedList[];
  overlay?: ExportedOverlay;
  music?: ExportedMusic;
};

export type ImportSummary = Record<keyof ExportedData, { added: number; skipped: number }> & {
  commands: { added: number; skipped: number; replaced?: number };
  /** `replaced`: alerts of the commands `replaceCommands` replaced. */
  overlay: { added: number; skipped: number; replaced?: number };
};
