import type { DiscordRepository } from './discord';
import type { StoredStream, StreamEvent, StreamSummary, StreamWinner } from './streamSummary';
import type { UserRole } from '../actions/userRoles';
import type { ChatEventSourceType } from '../configuration/chatEvents';
import type { AccountProfile, ChannelState, ReadyChannel, SetUsernameResult, Tokens, TwitchIdentity, TwitchUser } from './accounts';
import type {
  ChatCommand, ChatCommandDefaultValueEntry, ChatCommandDefaultValues, NewChatCommand, RemoveChatCommandResult,
} from './commands';
import type { ExportedData, ImportSummary } from './dataTransfer';
import type { ChatEvent } from './events';
import type { Giveaway, GiveawayEntry, GiveawayPerson, GiveawayPhase, GiveawaySettings, PastGiveaway } from './giveaway';
import type { ChatListDetails, ChatListExpirationChange, ChatListItem, ExpiredChatListItem } from './lists';
import type { NewPanelSession, PanelModeration, StoredPanelSession } from './panelSessions';
import type { BuiltinCommandPermission } from './permissions';
import type { ChannelSettings, ChannelSettingsChanges, StoredChannelSettings } from './settings';
import type { ChatReaction, NewChatReaction } from './reactions';
import type { ChatTimer } from './timers';
import type {
  NewOverlayAsset, NewOverlayElement, OverlayAsset, OverlayFiredTrigger, OverlaySettings, OverlayTrigger, OverlayTriggerRef,
} from './overlay';
import type {
  MusicCommandSettings, MusicPlaylistItem, MusicProviderId, MusicQueueItem, MusicQueueRejection, MusicRequester, MusicSettings, MusicSong,
} from './music';
import type { MusicCommandName, MusicShortcutName } from '../configuration/musicCommands';
import type { AccountConsent, ChannelUsage, UsageCount } from './telemetry';

/*
 * Ports: what the core needs from storage. libs/db implements them. Everything that belongs to a
 * channel takes its `channelId` (the broadcaster's database user ID), never a Twitch ID.
 * Writes receive values the use cases (useCases/) already normalized and validated; the
 * repositories only check what depends on stored data (duplicates, missing rows, closed lists).
 */

/**
 * User accounts, created from their Twitch identity. A new account gets a generic username; logging in
 * again only updates its Twitch login.
 */
export interface UserRepository {
  getUserByTwitchId: (twitchId: string) => Promise<TwitchUser | undefined>;
  /** By Twitch login (with or without @, any case). */
  getUserByTwitchUsername: (twitchUsername: string) => Promise<TwitchUser | undefined>;
  ensureUser: (twitchId: string, twitchUsername: string) => Promise<TwitchUser>;
  getPublicId: (userId: number) => Promise<string | undefined>;
  getProfile: (userId: number) => Promise<AccountProfile | undefined>;
  /** Stores a normalized username and marks it as chosen. */
  setUsername: (userId: number, username: string) => Promise<SetUsernameResult>;
}

/** Channel rows and the bot assigned to each channel. */
export interface ChannelRepository {
  ensureChannelSettings: (broadcasterUserId: number) => Promise<void>;
  ensureBot: (userId: number) => Promise<number>;
  assignBotToChannel: (broadcasterUserId: number, botId: number) => Promise<void>;
  /** The bot of a channel, by its broadcaster's Twitch login. */
  getChannelBot: (broadcasterTwitchUsername: string) => Promise<TwitchUser | undefined>;
  /** The broadcaster of every channel, ready or not; with `only`, just that one. */
  getChannels: (only?: { id: number } | { publicId: string }) => Promise<TwitchUser[]>;
  /** With `channelIds`, only among those. */
  getReadyChannels: (channelIds?: readonly number[]) => Promise<ReadyChannel[]>;
  /** Whether a user owns a channel and whether it is the bot of any channel. */
  getAccountRoles: (userId: number) => Promise<{ broadcaster: boolean; bot: boolean }>;
  /** The channel (its broadcaster's user ID) whose overlay uses this token. */
  getChannelIdByOverlayToken: (token: string) => Promise<number | undefined>;
  /** The overlay token of a channel, by its broadcaster's user ID. */
  getOverlayToken: (broadcasterUserId: number) => Promise<string | undefined>;
  /** Replaces the overlay token of a broadcaster's channel and returns the new one. */
  regenerateOverlayToken: (broadcasterUserId: number) => Promise<string>;
  /** Whether a page of the overlay ever connected. */
  hasUsedOverlay: (broadcasterUserId: number) => Promise<boolean>;
  markOverlayUsed: (broadcasterUserId: number) => Promise<void>;
  /** Whether the bot runs a channel; undefined for a channel that does not exist. */
  getChannelState: (broadcasterUserId: number) => Promise<ChannelState | undefined>;
  /** Moves the channel's last activity to `at` (never back). */
  recordChannelActivity: (broadcasterUserId: number, at: number) => Promise<void>;
  /** Pauses the channel, or with null lets the bot run it again. */
  setChannelPause: (broadcasterUserId: number, pause: ChannelState['pause']) => Promise<void>;
}

/** Permission roles and built-in command roles, kept in memory after initializeCommandPermissions. */
export interface CommandPermissionRepository {
  /** Seeds the roles and built-in command roles and loads them. */
  initializeCommandPermissions: (builtinCommands: BuiltinCommandPermission[]) => Promise<void>;
  getCommandPermissionRoleId: (role: UserRole) => number;
  parseCommandPermissionRole: (value: string) => UserRole | undefined;
  isCommandPermissionRole: (value: string) => value is UserRole;
  getBuiltinCommandRole: (alias: string) => UserRole | undefined;
  getCommandPermissionDescription: (role: UserRole) => string;
}

/** Per-channel options, kept in memory so permission checks and the AI stay synchronous. */
export interface ChannelSettingsRepository {
  refreshChannelSettings: () => Promise<void>;
  /** Every setting: the stored ones, and the defaults for the rest. */
  getChannelSettings: (channelId: number) => ChannelSettings;
  /** Only the settings the channel changed. */
  getStoredChannelSettings: (channelId: number) => StoredChannelSettings;
  /** Saves the given settings (null: back to the default) and leaves the rest as they are. */
  saveChannelSettings: (channelId: number, changes: ChannelSettingsChanges) => Promise<void>;
  getBuiltinCommandRequiredRole: (channelId: number, command: string) => UserRole | undefined;
}

/** Stored chat commands and their default values, cached in memory after initializeChatCommandRuntime. */
export interface ChatCommandRepository {
  initializeChatCommandPermissions: () => Promise<void>;
  refreshChatCommandCache: () => Promise<void>;
  initializeChatCommandRuntime: () => Promise<void>;
  /** By alias, with or without !, in any case. */
  getChatCommand: (channelId: number, alias: string) => ChatCommand | undefined;
  getChatCommandDefaultValues: (commandValueId: number, rawLookupValue: string) => Promise<ChatCommandDefaultValues | undefined>;
  getChatCommandAliases: (channelId: number, viewerRole?: UserRole) => string[];
  getChatSubcommandAliases: (channelId: number) => string[];
  /** The commands of the channel, without its subcommands unless asked. */
  getChatCommands: (channelId: number, options?: { includeSubcommands?: boolean }) => ChatCommand[];
  /** Rejects aliases that already belong to a command of the channel. */
  addChatCommand: (channelId: number, command: NewChatCommand) => Promise<ChatCommand>;
  /** Replaces a command, keeping its ID and defaults. Rejects aliases that belong to another command of the channel. */
  updateChatCommand: (channelId: number, commandId: number, command: NewChatCommand) => Promise<ChatCommand>;
  /** Adds one to the counter of a command, at once however many run together. Returns the new number. */
  incrementChatCommandCounter: (commandId: number) => Promise<number>;
  setChatCommandCounter: (commandId: number, counter: number) => Promise<ChatCommand>;
  updateChatCommandDescription: (commandId: number, description: string) => Promise<ChatCommand>;
  /** `alias` is normalized. Undefined when the channel has no such alias. */
  removeChatCommand: (channelId: number, alias: string) => Promise<RemoveChatCommandResult | undefined>;
  /** Replaces the values of one field and lookup key. */
  saveChatCommandDefaultValue: (commandId: number, targetField: string, lookupValue: string, values: Record<string, string | string[]>) => Promise<void>;
  removeChatCommandDefaultValues: (commandId: number, filter: { targetField?: string; lookupValue?: string }) => Promise<number>;
  getChatCommandDefaults: (commandId: number) => Promise<ChatCommandDefaultValueEntry[]>;
}

/** Actions that run on Twitch events and channel point rewards. */
export interface ChatEventRepository {
  /** Creates or replaces the event of its source and key. */
  addChatEvent: (channelId: number, event: ChatEvent) => Promise<void>;
  /** The key is compared in lowercase. */
  getChatEvent: (channelId: number, sourceType: ChatEventSourceType, eventKey: string) => Promise<ChatEvent | undefined>;
  /** Every event of the channel, by source and key. */
  getChatEvents: (channelId: number) => Promise<ChatEvent[]>;
  /** Starts the wait of an event that is about to run. False while it still waits for the run before. */
  claimEventRun: (channelId: number, sourceType: ChatEventSourceType, eventKey: string, now: number) => Promise<boolean>;
  /** Counts the wait from now, without running the event. */
  holdEvent: (channelId: number, sourceType: ChatEventSourceType, eventKey: string, now: number) => Promise<void>;
  /** Whether the event existed. */
  removeChatEvent: (channelId: number, sourceType: ChatEventSourceType, eventKey: string) => Promise<boolean>;
}

/** What the bot does when someone writes a phrase in the chat, cached in memory: every message reads it. */
export interface ChatReactionRepository {
  getChatReactions: (channelId: number) => Promise<ChatReaction[]>;
  /** Forgets the cache, after a write that goes past this repository (an import). */
  refreshChatReactionCache: () => void;
  addChatReaction: (channelId: number, reaction: NewChatReaction) => Promise<ChatReaction>;
  /** Whether the reaction existed. */
  updateChatReaction: (channelId: number, reaction: ChatReaction) => Promise<boolean>;
  /** Whether the reaction existed. */
  removeChatReaction: (channelId: number, reactionId: number) => Promise<boolean>;
}

/** Actions that run every N minutes while the stream is live. */
export interface ChatTimerRepository {
  /** Creates or replaces the timer with that name. */
  addChatTimer: (channelId: number, timer: ChatTimer) => Promise<void>;
  getChatTimer: (channelId: number, name: string) => Promise<ChatTimer | undefined>;
  getChatTimers: (channelId: number) => Promise<ChatTimer[]>;
  /** Whether the timer existed. */
  removeChatTimer: (channelId: number, name: string) => Promise<boolean>;
}

/**
 * Lists of items that commands read and write, by normalized name. Items are compared by their
 * "key" as text. Adding items to a missing or closed list fails.
 */
export interface ChatListRepository {
  saveChatList: (channelId: number, name: string, options?: { initialItem?: ChatListItem; expiration?: ChatListExpirationChange }) => Promise<boolean>;
  addUniqueChatListItem: (channelId: number, name: string, item: ChatListItem) => Promise<number | false>;
  removeChatListItem: (channelId: number, name: string, key: string) => Promise<boolean>;
  removeChatList: (channelId: number, name: string) => Promise<boolean>;
  cleanChatList: (channelId: number, name: string) => Promise<number>;
  setChatListAvailability: (channelId: number, name: string, isAvailable: boolean) => Promise<boolean>;
  getChatListAvailability: (channelId: number, name: string) => Promise<boolean | undefined>;
  getChatListTemplateData: (channelId: number) => Promise<Record<string, Record<string, unknown>>>;
  /** Merges the changes into the item with that key and validates the result; the key cannot change. */
  updateChatListItem: (channelId: number, name: string, key: string, changes: ChatListItem) => Promise<boolean>;
  getChatLists: (channelId: number) => Promise<Record<string, ChatListItem[]>>;
  /** Every list of the channel by name, with its availability, expiration, and items. */
  getChatListDetails: (channelId: number) => Promise<ChatListDetails[]>;
  getExpiredChatListItems: (channelId: number, now?: number) => Promise<ExpiredChatListItem[]>;
  removeChatListItemById: (itemId: number) => Promise<void>;
}

/** Encrypted per-channel variables for command requests. */
export interface UserVariableRepository {
  /** Creates or replaces a variable. */
  setUserVariable: (channelId: number, name: string, value: string) => Promise<void>;
  /** Whether the variable existed. */
  removeUserVariable: (channelId: number, name: string) => Promise<boolean>;
  getUserVariableNames: (channelId: number) => Promise<string[]>;
  getUserVariableValue: (channelId: number, name: string) => Promise<string | undefined>;
}

/** Encrypted OAuth tokens, one pair per Twitch account, whatever roles the account has. */
export interface TokenRepository {
  /** Tokens of a stored account, by Twitch ID. */
  loadAccountTokens: (twitchId: string) => Promise<Tokens | undefined>;
  /** Stores the account the identity belongs to (updating its login if it changed) and replaces its tokens. */
  saveAccountTokens: (identity: TwitchIdentity, tokens: Tokens) => Promise<TwitchUser>;
  /**
   * Deletes the tokens of an account. With `onlyIfRefreshToken`, only while the stored refresh token is
   * still that one (a login that stored new tokens meanwhile keeps them). Returns whether it deleted any.
   */
  deleteAccountTokens: (twitchId: string, onlyIfRefreshToken?: string) => Promise<boolean>;
}

/** The panel sessions, by the hash of their ID. Times are ms since the epoch. */
export interface PanelSessionRepository {
  create: (session: NewPanelSession) => Promise<void>;
  /** A session with its account's Twitch ID and login, expired or not. */
  find: (idHash: string) => Promise<StoredPanelSession | undefined>;
  updateModeration: (idHash: string, moderation: PanelModeration) => Promise<void>;
  /** Moves the expiration of a session that is still in use. */
  touch: (idHash: string, lastSeenAt: number, expiresAt: number) => Promise<void>;
  delete: (idHash: string) => Promise<void>;
  /** Deletes the sessions that expired by `now`; returns how many. */
  deleteExpired: (now: number) => Promise<number>;
  /** Deletes every session of an account (it disconnected); returns how many. */
  deleteForUser: (userId: number) => Promise<number>;
}

/** The overlay of a broadcaster's channel: its canvas, triggers with their elements, and files. */
export interface OverlayRepository {
  getSettings: (channelId: number) => Promise<OverlaySettings | undefined>;
  /** False when the channel has no overlay. */
  saveSettings: (channelId: number, settings: OverlaySettings) => Promise<boolean>;
  listTriggers: (channelId: number) => Promise<OverlayTrigger[]>;
  /** Which of these triggers the channel has enabled, with their IDs and cooldowns. */
  findEnabledTriggers: (channelId: number, refs: OverlayTriggerRef[]) => Promise<OverlayFiredTrigger[]>;
  /** Stores the trigger with exactly these elements, in order. Files must belong to the channel. */
  saveTrigger: (
    channelId: number, ref: OverlayTriggerRef, enabled: boolean, elements: NewOverlayElement[], cooldownSeconds?: number, queued?: boolean,
  ) => Promise<OverlayTrigger>;
  removeTrigger: (channelId: number, ref: OverlayTriggerRef) => Promise<boolean>;
  /** Adds a file within the channel quota (OverlayStorageLimitError otherwise). */
  addAsset: (channelId: number, asset: NewOverlayAsset) => Promise<OverlayAsset>;
  listAssets: (channelId: number) => Promise<OverlayAsset[]>;
  findAssetBySha256: (channelId: number, sha256: string) => Promise<OverlayAsset | undefined>;
  getAssetByStorageKey: (storageKey: string) => Promise<OverlayAsset | undefined>;
  /** Removes a file no element uses (OverlayAssetInUseError otherwise); undefined when it does not exist. */
  removeAsset: (channelId: number, assetId: number) => Promise<OverlayAsset | undefined>;
  /** The storage keys of every channel's files: what is not here can go from the folder. */
  listStorageKeys: () => Promise<string[]>;
}

/** The song requests of a channel: its settings, the commands it changed, its queue, and its playlist. */
export interface MusicRepository {
  /** The defaults when the channel never changed any. */
  getSettings: (channelId: number) => Promise<MusicSettings>;
  /** Saves what is given and leaves the rest as it is. */
  saveSettings: (channelId: number, changes: Partial<MusicSettings>) => Promise<void>;
  /** The channel's own key of a provider of songs, stored encrypted. */
  getProviderKey: (channelId: number, provider: MusicProviderId) => Promise<string | undefined>;
  setProviderKey: (channelId: number, provider: MusicProviderId, key: string | null) => Promise<void>;
  /** Only the commands the channel changed. */
  getCommands: (channelId: number) => Promise<Map<MusicCommandName, MusicCommandSettings>>;
  saveCommand: (channelId: number, name: MusicCommandName, settings: MusicCommandSettings) => Promise<void>;
  /** The shortcuts the channel turned off. */
  getDisabledShortcuts: (channelId: number) => Promise<MusicShortcutName[]>;
  saveShortcut: (channelId: number, name: MusicShortcutName, enabled: boolean) => Promise<void>;
  /** The songs in order: the first one is playing. */
  getQueue: (channelId: number) => Promise<MusicQueueItem[]>;
  /** Adds a song at the end within the limits, which do not count the song that plays, and says its place (0: it plays now). */
  addToQueue: (
    channelId: number, song: MusicSong, requester: MusicRequester, limits: { queue?: number; user?: number },
  ) => Promise<{ item: MusicQueueItem; position: number } | MusicQueueRejection>;
  /** Pauses the music of every channel that has it on. */
  pauseAll: () => Promise<void>;
  /** Adds a song nobody asked for, only when the queue is empty. */
  addToEmptyQueue: (channelId: number, song: MusicSong) => Promise<boolean>;
  /**
   * Plays a song now; the ones that wait stay. One that was waiting comes from there, with who asked for it. The one that
   * played leaves and is returned, or with `keepCurrent` waits first.
   */
  playNow: (
    channelId: number, song: MusicSong & { requester?: MusicQueueItem['requester'] }, options?: { keepCurrent?: boolean },
  ) => Promise<MusicQueueItem | undefined>;
  /** The last songs that played, the newest first. Only while the process runs. */
  getPlayed: (channelId: number) => readonly MusicQueueItem[];
  setPlayed: (channelId: number, songs: readonly MusicQueueItem[]) => void;
  /** The song that was removed. */
  removeFromQueue: (channelId: number, itemId: number) => Promise<MusicQueueItem | undefined>;
  /** Removes the songs that wait and leaves the one that plays. How many they were. */
  clearQueue: (channelId: number) => Promise<number>;
  /** Moves a waiting song right after the one that plays. False when it is not waiting. */
  promoteInQueue: (channelId: number, itemId: number) => Promise<boolean>;
  getPlaylist: (channelId: number) => Promise<MusicPlaylistItem[]>;
  /** Undefined when the song is already there. */
  addToPlaylist: (channelId: number, song: MusicSong) => Promise<MusicPlaylistItem | undefined>;
  removeFromPlaylist: (channelId: number, itemId: number) => Promise<boolean>;
  clearPlaylist: (channelId: number) => Promise<number>;
}

/**
 * The giveaways of a channel: the current one, until it is finished, and what is left of the previous ones. Changes of phase
 * only happen from the phases they say, and answer whether they did: the clock, the chat, and the panel may come together.
 */
export interface GiveawayRepository {
  /** The one that is not finished. */
  getCurrent: (channelId: number) => Promise<Giveaway | undefined>;
  /** The channels that have a current one. */
  getActiveChannels: () => Promise<number[]>;
  /** The settings of the last one, finished or not. */
  getLastSettings: (channelId: number) => Promise<GiveawaySettings | undefined>;
  /** The finished ones, the newest first. */
  getPast: (channelId: number, limit: number) => Promise<PastGiveaway[]>;
  /** Opens a giveaway and forgets the people of the previous ones, except when they are `copied` to this one. */
  create: (channelId: number, settings: GiveawaySettings, now: number, options?: { copyFrom?: number }) => Promise<Giveaway>;
  setPhase: (giveawayId: number, from: readonly GiveawayPhase[], phase: GiveawayPhase, now: number, changes?: { cry?: string }) => Promise<boolean>;
  /**
   * Draws among everybody who is in at that moment and begins the fight: `draw` gives the order, the one who wins first and
   * the first one to fall last. In a rematch the finalist of the one before is left out.
   */
  startFight: (
    giveawayId: number, from: readonly GiveawayPhase[], draw: (people: number[]) => { order: readonly number[]; seconds: number }, now: number,
  ) => Promise<boolean>;
  /** Keeps it as a previous one. False when it is in another phase. */
  finish: (giveawayId: number, from: readonly GiveawayPhase[], now: number) => Promise<boolean>;
  /** Forgets it. False when it is in another phase. */
  remove: (giveawayId: number, from: readonly GiveawayPhase[]) => Promise<boolean>;
  /** Only while it is open. False when they are already in. */
  addPerson: (giveawayId: number, person: GiveawayPerson, now: number) => Promise<boolean>;
  /** Only before the fight. The name of who was removed; undefined when they are no longer in. */
  removePerson: (giveawayId: number, entryId: number) => Promise<string | undefined>;
  /** Who can fight: without the ones who did not write. */
  countPeople: (giveawayId: number) => Promise<number>;
  /** The newest first. */
  getLastPeople: (giveawayId: number, limit: number) => Promise<GiveawayEntry[]>;
  /** In the order of the draw: the finalist first. */
  getFighters: (giveawayId: number, limit: number) => Promise<GiveawayEntry[]>;
  /** The last ones whose avatar was never asked for. */
  getPeopleWithoutAvatar: (giveawayId: number, limit: number) => Promise<GiveawayEntry[]>;
  /** Null: they have none, and it is not asked for again. */
  setAvatars: (giveawayId: number, avatars: ReadonlyMap<string, string | null>) => Promise<void>;
}

/** Export and import of a channel's data. The data to import is already validated (useCases/exportFormat.ts). */
export interface DataTransfer {
  exportUserData: (channelId: number) => Promise<ExportedData>;
  importUserData: (channelId: number, data: ExportedData, force: boolean, replaceCommands?: boolean) => Promise<ImportSummary>;
}

/**
 * Data access of the bot. Entry points build it once over an open connection and pass it down:
 * the core reaches it through ChannelContext.repos.
 */
/** The anonymous identities and the consent telemetry depends on. */
export interface TelemetryRepository {
  /** The installation's random ID (created by the migration that added telemetry). */
  getInstallationId: () => Promise<string>;
  /** Whether any account accepted the terms, of any version: until one does, nothing is sent. */
  hasAcceptedTerms: () => Promise<boolean>;
  /** Every account's Twitch login and panel username: telemetry redacts them wherever they appear. */
  getAccountNames: () => Promise<string[]>;
  /** What every channel has configured, for the daily heartbeats. */
  getChannelUsage: () => Promise<ChannelUsage[]>;
  /** Adds to the stored counters; counters of accounts that no longer exist are dropped. */
  addUsageCounters: (counts: readonly UsageCount[]) => Promise<void>;
  /** The stored counters since the last heartbeat. */
  getUsageCounters: () => Promise<UsageCount[]>;
  /** When the installation last sent its heartbeat (ms), or null before the first. */
  getLastHeartbeatAt: () => Promise<number | null>;
  /** Records a heartbeat at `at` and clears the counters it sent (all of them). */
  completeHeartbeat: (at: number) => Promise<void>;
  /** An account's acceptance, switch, and telemetry ID; undefined when it does not exist. */
  getAccountConsent: (userId: number) => Promise<AccountConsent | undefined>;
  /** Changes what is given; false when the account does not exist. */
  setAccountConsent: (userId: number, changes: { termsAcceptedVersion?: string; shareStats?: boolean }) => Promise<boolean>;
}

export interface StreamSummaryRepository {
  /**
   * The stream that Twitch says started at that time is live. It goes on with what the stored one counted,
   * or starts over.
   */
  open: (channelId: number, twitchStartedAt: number, now: number, goesOn: boolean) => Promise<void>;
  /** Ends the open stream. Without a time, when it was last seen live. */
  close: (channelId: number, endedAt?: number) => Promise<void>;
  addMessages: (channelId: number, viewers: Array<{ twitchId: string; name: string; messages: number }>) => Promise<void>;
  /** Counts a song asked while a stream is open; otherwise nothing. */
  addSong: (channelId: number, viewer: { twitchId: string; name: string }) => Promise<void>;
  /** Counts a follow, a new sub, or a raid while a stream is open; otherwise nothing. */
  addEvent: (channelId: number, event: StreamEvent) => Promise<void>;
  get: (channelId: number) => Promise<StoredStream | undefined>;
  /** Only its times, without reading who was in it: asked every few seconds while live. */
  getTimes: (channelId: number) => Promise<Pick<StoredStream, 'twitchStartedAt' | 'seenAt' | 'endedAt'> | undefined>;
  /** The giveaways won between those times, oldest first. */
  getWinners: (channelId: number, from: number, to: number) => Promise<StreamWinner[]>;
  /** Keeps the summary of a stream that is about to be replaced, and only the newest ones. */
  archive: (channelId: number, summary: StreamSummary) => Promise<void>;
  /** The archived summaries, newest first. */
  getHistory: (channelId: number) => Promise<StreamSummary[]>;
}

export interface Repositories {
  users: UserRepository;
  channels: ChannelRepository;
  permissions: CommandPermissionRepository;
  channelSettings: ChannelSettingsRepository;
  chatCommands: ChatCommandRepository;
  chatEvents: ChatEventRepository;
  chatTimers: ChatTimerRepository;
  chatReactions: ChatReactionRepository;
  chatLists: ChatListRepository;
  userVariables: UserVariableRepository;
  tokens: TokenRepository;
  panelSessions: PanelSessionRepository;
  overlay: OverlayRepository;
  music: MusicRepository;
  giveaways: GiveawayRepository;
  dataTransfer: DataTransfer;
  telemetry: TelemetryRepository;
  streamSummary: StreamSummaryRepository;
  discord: DiscordRepository;
}
