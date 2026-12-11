import type { ChannelPauseReason, ChannelState, TwitchUser } from '../domain/accounts';
import type { ExportedData, ImportSummary } from '../domain/dataTransfer';
import type { ChannelRepository, CommandPermissionRepository, DataTransfer, UserRepository } from '../domain/ports';
import { parseExportedData } from './exportFormat';
import { exportDataTree, type ExportRoot } from './exportTree';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether a running channel has gone `inactivityDays` without a stream or panel use, so the bot pauses it.
 * 0 days never pauses; a paused channel is not inactive again.
 */
export const isChannelInactive = (state: ChannelState, now: number, inactivityDays: number): boolean => (
  inactivityDays > 0 && !state.pause && now - state.lastActiveAt >= inactivityDays * DAY_MS
);

/** A channel as a whole: its account, its overlay token, whether the bot runs it, and its data as an export file. */
export interface ChannelService {
  /** The stored account with that Twitch login (with or without @, any case). */
  findAccount: (username: string) => Promise<TwitchUser | undefined>;
  getOverlayToken: (channelId: number) => Promise<string | undefined>;
  /** Replaces the overlay token: overlays with the old one stop receiving events. */
  regenerateOverlayToken: (channelId: number) => Promise<string>;
  exportData: (channelId: number) => Promise<ExportedData>;
  /** One command, event, or overlay alert with everything it needs (exportTree.ts); undefined when it does not exist. */
  exportTreeData: (channelId: number, root: ExportRoot) => Promise<ExportedData | undefined>;
  /** Validates a whole export file without writing anything. */
  parseExportedData: (raw: unknown) => ExportedData;
  /** Imports data, optionally replacing matching commands while preserving all other channel data. */
  importData: (channelId: number, data: ExportedData, force: boolean, replaceCommands?: boolean) => Promise<ImportSummary>;
  /** Whether the bot runs the channel; throws for a channel that does not exist. */
  getState: (channelId: number) => Promise<ChannelState>;
  /** Marks the channel paused. A manual pause replaces an inactivity pause; an inactivity pause never replaces a manual one. */
  pause: (channelId: number, reason: ChannelPauseReason, at?: number) => Promise<ChannelState>;
  /** Lets the bot run the channel again; its activity counts from `at`. */
  resume: (channelId: number, at?: number) => Promise<ChannelState>;
  /** The channel was used (a stream started, the panel managed it). */
  recordActivity: (channelId: number, at?: number) => Promise<void>;
}

export const createChannelService = ({ users, channels, permissions, dataTransfer }: {
  users: UserRepository;
  channels: ChannelRepository;
  permissions: CommandPermissionRepository;
  dataTransfer: DataTransfer;
}): ChannelService => ({
  findAccount: (twitchUsername) => users.getUserByTwitchUsername(twitchUsername),
  getOverlayToken: (channelId) => channels.getOverlayToken(channelId),
  regenerateOverlayToken: (channelId) => channels.regenerateOverlayToken(channelId),
  exportData: (channelId) => dataTransfer.exportUserData(channelId),
  exportTreeData: async (channelId, root) => exportDataTree(await dataTransfer.exportUserData(channelId), root),
  parseExportedData: (raw) => parseExportedData(raw, permissions),
  importData: (channelId, data, force, replaceCommands) => dataTransfer.importUserData(channelId, data, force, replaceCommands),
  getState: (channelId) => loadState(channels, channelId),
  pause: async (channelId, reason, at = Date.now()) => {
    const state = await loadState(channels, channelId);
    if (state.pause && (state.pause.reason === reason || reason === 'inactive')) return state;
    const pause = { reason, at };
    await channels.setChannelPause(channelId, pause);
    return { ...state, pause };
  },
  resume: async (channelId, at = Date.now()) => {
    const state = await loadState(channels, channelId);
    if (state.pause) await channels.setChannelPause(channelId, null);
    await channels.recordChannelActivity(channelId, at);
    return { lastActiveAt: Math.max(state.lastActiveAt, at), pause: null };
  },
  recordActivity: (channelId, at = Date.now()) => channels.recordChannelActivity(channelId, at),
});

const loadState = async (channels: ChannelRepository, channelId: number): Promise<ChannelState> => {
  const state = await channels.getChannelState(channelId);
  if (!state) throw new Error('The broadcaster has no channel.');
  return state;
};
