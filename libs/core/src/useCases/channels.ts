import type { TwitchUser } from '../domain/accounts';
import type { ExportedData, ImportSummary } from '../domain/dataTransfer';
import type { ChannelRepository, CommandPermissionRepository, DataTransfer, UserRepository } from '../domain/ports';
import { parseExportedData } from './exportFormat';
import { exportCommandTree } from './commandExport';

/** A channel as a whole: its account, its overlay token, and its data as an export file. */
export interface ChannelService {
  /** The stored account with that Twitch login (with or without @, any case). */
  findAccount: (username: string) => Promise<TwitchUser | undefined>;
  getOverlayToken: (channelId: number) => Promise<string | undefined>;
  /** Replaces the overlay token: overlays with the old one stop receiving events. */
  regenerateOverlayToken: (channelId: number) => Promise<string>;
  exportData: (channelId: number) => Promise<ExportedData>;
  exportCommandData: (channelId: number, alias: string) => Promise<ExportedData | undefined>;
  /** Validates a whole export file without writing anything. */
  parseExportedData: (raw: unknown) => ExportedData;
  /** Imports data, optionally replacing matching commands while preserving all other channel data. */
  importData: (channelId: number, data: ExportedData, force: boolean, replaceCommands?: boolean) => Promise<ImportSummary>;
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
  exportCommandData: async (channelId, alias) => exportCommandTree(await dataTransfer.exportUserData(channelId), alias),
  parseExportedData: (raw) => parseExportedData(raw, permissions),
  importData: (channelId, data, force, replaceCommands) => dataTransfer.importUserData(channelId, data, force, replaceCommands),
});
