import type { ChannelSettingsRepository } from '../domain/ports';
import type { ChannelSettings } from '../domain/settings';

/** Per-channel options. */
export interface ChannelSettingsService {
  getSettings: (channelId: number) => ChannelSettings;
  /** Lets moderators use the admin commands, except the one that changes this option. */
  setAllowModAdminCommands: (channelId: number, allow: boolean) => Promise<void>;
}

export const createChannelSettingsService = ({ channelSettings }: {
  channelSettings: ChannelSettingsRepository;
}): ChannelSettingsService => ({
  getSettings: (channelId) => channelSettings.getChannelSettings(channelId),
  setAllowModAdminCommands: (channelId, allow) => channelSettings.setAllowModAdminCommands(channelId, allow),
});
