import type { UserRole } from '../actions/userRoles';
import type { ChatEventSourceType } from '../configuration/chatEvents';
import type { ChatCommandDefinition } from '../services/chatCommandExecutor';
import type { ReadyChannel, Tokens, TwitchIdentity, TwitchUser } from './accounts';
import type { ChatCommand, ChatCommandDefaultValues, RemoveChatCommandResult } from './commands';
import type { ExportedData, ImportSummary } from './dataTransfer';
import type { ChatEvent } from './events';
import type { ChatListExpirationChange, ChatListItem, ExpiredChatListItem } from './lists';
import type { BuiltinCommandPermission } from './permissions';
import type { ChannelSettings } from './settings';
import type { ChatTimer } from './timers';

/*
 * Ports: what the core needs from storage. src/db implements them. Everything that belongs to a
 * channel takes its `channelId` (the broadcaster's database user ID), never a Twitch ID.
 */

/** User accounts, created from their Twitch identity. */
export interface UserRepository {
  getUserByTwitchId: (twitchId: string) => Promise<TwitchUser | undefined>;
  getUserByUsername: (username: string) => Promise<TwitchUser | undefined>;
  ensureUser: (twitchId: string, username: string) => Promise<TwitchUser>;
}

/** Channel rows and the bot assigned to each channel. */
export interface ChannelRepository {
  ensureChannelSettings: (broadcasterUserId: number) => Promise<void>;
  ensureBot: (userId: number) => Promise<number>;
  assignBotToChannel: (broadcasterUserId: number, botId: number) => Promise<void>;
  getChannelBot: (broadcasterUsername: string) => Promise<TwitchUser | undefined>;
  getReadyChannels: () => Promise<ReadyChannel[]>;
  /** Whether a user owns a channel and whether it is the bot of any channel. */
  getAccountRoles: (userId: number) => Promise<{ broadcaster: boolean; bot: boolean }>;
  /** The channel (its broadcaster's user ID) whose overlay uses this token. */
  getChannelIdByOverlayToken: (token: string) => Promise<number | undefined>;
  /** The overlay token of a channel, by its broadcaster's user ID. */
  getOverlayToken: (broadcasterUserId: number) => Promise<string | undefined>;
  /** Replaces the overlay token of a broadcaster's channel and returns the new one. */
  regenerateOverlayToken: (broadcasterUserId: number) => Promise<string>;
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
  getAllowedViewerRoles: (requiredRole: UserRole) => ReadonlySet<UserRole>;
  roleHasCommandAccess: (viewerRole: UserRole, requiredRole: UserRole) => boolean;
  areCommandRolesCompatible: (parentRole: UserRole, referencedRole: UserRole) => boolean;
}

/** Per-channel options changed from the chat, kept in memory so permission checks stay synchronous. */
export interface ChannelSettingsRepository {
  refreshChannelSettings: () => Promise<void>;
  getChannelSettings: (channelId: number) => ChannelSettings;
  setAllowModAdminCommands: (channelId: number, allow: boolean) => Promise<void>;
  getBuiltinCommandRequiredRole: (channelId: number, command: string) => UserRole | undefined;
}

/** Stored chat commands and their default values, cached in memory after initializeChatCommandRuntime. */
export interface ChatCommandRepository {
  initializeChatCommandPermissions: () => Promise<void>;
  refreshChatCommandCache: () => Promise<void>;
  initializeChatCommandRuntime: () => Promise<void>;
  getChatCommand: (channelId: number, alias: string) => ChatCommand | undefined;
  addChatCommandDefaultValue: (channelId: number, rawAlias: string, rawTargetField: string, rawLookupValue: string, rawValues: Record<string, string | string[]>) => Promise<void>;
  getChatCommandDefaultValues: (commandValueId: number, rawLookupValue: string) => Promise<ChatCommandDefaultValues | undefined>;
  removeChatCommandDefaultValue: (channelId: number, rawAlias: string, rawTargetField?: string, rawLookupValue?: string) => Promise<number>;
  getChatCommandAliases: (channelId: number, viewerRole?: UserRole) => string[];
  getChatSubcommandAliases: (channelId: number) => string[];
  getChatCommands: (channelId: number) => ChatCommand[];
  addChatCommand: (channelId: number, rawAliases: string[], definition: ChatCommandDefinition, description?: string, requiredRole?: UserRole, isSubcommand?: boolean) => Promise<ChatCommand>;
  updateChatCommandDescription: (channelId: number, rawAlias: string, description: string) => Promise<ChatCommand>;
  removeChatCommand: (channelId: number, rawAlias: string) => Promise<RemoveChatCommandResult | undefined>;
}

/** Actions that run on Twitch events and channel point rewards. */
export interface ChatEventRepository {
  addChatEvent: (channelId: number, sourceType: ChatEventSourceType, rawEventKey: string, rawAction: string, rawDescription?: string) => Promise<ChatEvent>;
  getChatEvent: (channelId: number, sourceType: ChatEventSourceType, rawEventKey: string) => Promise<ChatEvent | undefined>;
  removeChatEvent: (channelId: number, sourceType: ChatEventSourceType, rawEventKey: string) => Promise<boolean>;
}

/** Actions that run every N minutes while the stream is live. */
export interface ChatTimerRepository {
  addChatTimer: (channelId: number, rawName: string, rawMinutes: string | number, rawAction: string, rawDescription?: string) => Promise<ChatTimer>;
  getChatTimer: (channelId: number, rawName: string) => Promise<ChatTimer | undefined>;
  getChatTimers: (channelId: number) => Promise<ChatTimer[]>;
  removeChatTimer: (channelId: number, rawName: string) => Promise<string>;
}

/** Lists of items that commands read and write. */
export interface ChatListRepository {
  saveChatList: (channelId: number, rawName: string, options?: { initialItem?: unknown; expiration?: ChatListExpirationChange }) => Promise<boolean>;
  addUniqueChatListItem: (channelId: number, rawName: string, rawItem: unknown) => Promise<number | false>;
  removeChatListItem: (channelId: number, rawName: string, rawKey: string) => Promise<boolean>;
  removeChatList: (channelId: number, rawName: string) => Promise<boolean>;
  cleanChatList: (channelId: number, rawName: string) => Promise<number>;
  setChatListAvailability: (channelId: number, rawName: string, isAvailable: boolean) => Promise<boolean>;
  getChatListAvailability: (channelId: number, rawName: string) => Promise<boolean | undefined>;
  getChatListTemplateData: (channelId: number) => Promise<Record<string, Record<string, unknown>>>;
  updateChatListItem: (channelId: number, rawName: string, rawKey: string, rawChanges: unknown) => Promise<boolean>;
  getChatLists: (channelId: number) => Promise<Record<string, ChatListItem[]>>;
  getExpiredChatListItems: (channelId: number, now?: number) => Promise<ExpiredChatListItem[]>;
  removeChatListItemById: (itemId: number) => Promise<void>;
}

/** Encrypted per-channel variables for command requests. */
export interface UserVariableRepository {
  setUserVariable: (channelId: number, rawName: string, rawValue: string) => Promise<string>;
  removeUserVariable: (channelId: number, rawName: string) => Promise<boolean>;
  getUserVariableNames: (channelId: number) => Promise<string[]>;
  getUserVariableValue: (channelId: number, name: string) => Promise<string | undefined>;
}

/** Encrypted OAuth tokens, one pair per Twitch account, whatever roles the account has. */
export interface TokenRepository {
  /** Tokens of a stored account, by Twitch ID. */
  loadAccountTokens: (twitchId: string) => Promise<Tokens | undefined>;
  /** Stores the account the identity belongs to (updating its login if it changed) and replaces its tokens. */
  saveAccountTokens: (identity: TwitchIdentity, tokens: Tokens) => Promise<TwitchUser>;
  /** Deletes the tokens of an account. Returns whether it had any. */
  deleteAccountTokens: (twitchId: string) => Promise<boolean>;
}

/** Export and import of a channel's data. */
export interface DataTransfer {
  parseExportedData: (raw: unknown) => ExportedData;
  exportUserData: (channelId: number) => Promise<ExportedData>;
  importUserData: (channelId: number, data: ExportedData, force: boolean) => Promise<ImportSummary>;
}

/**
 * Data access of the bot. Entry points build it once over an open connection and pass it down:
 * the core reaches it through ChannelContext.repos.
 */
export interface Repositories {
  users: UserRepository;
  channels: ChannelRepository;
  permissions: CommandPermissionRepository;
  channelSettings: ChannelSettingsRepository;
  chatCommands: ChatCommandRepository;
  chatEvents: ChatEventRepository;
  chatTimers: ChatTimerRepository;
  chatLists: ChatListRepository;
  userVariables: UserVariableRepository;
  tokens: TokenRepository;
  dataTransfer: DataTransfer;
}
