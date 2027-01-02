import { discordSchema } from '@runge-bot/contracts/discord';
import { channelPath, useChannelQuery } from '../resources';

/** The saved Discord channels of a channel and its settings. */
export const useDiscord = (channelId: string, enabled = true) => (
  useChannelQuery(channelId, 'discord', channelPath(channelId, 'discord'), discordSchema, { enabled })
);

type Target = { channelId?: number; channelName?: string };
type Channels = { id: number; name: string }[];

const plainName = (name: string) => name.trim().replace(/^#\s*/, '').toLowerCase();

/** Where something posts: the first channel when it names none, and none when the one it names is not connected. */
export const findDiscordChannel = (channels: Channels, { channelId, channelName }: Target) => (
  channelId || channelName
    ? channels.find(({ id }) => id === channelId) ?? channels.find(({ name }) => !!channelName && plainName(name) === plainName(channelName))
    : channels[0]
);

/** What a form keeps of the Discord part of a command or an event. */
export interface DiscordForm {
  discord: boolean;
  discordMessage: string;
  /** 0: the first channel. */
  discordChannel: number;
  discordChannelName: string;
}

export const toDiscordForm = (config?: Target & { message?: string }): DiscordForm => ({
  discord: !!config, discordMessage: config?.message ?? '', discordChannel: config?.channelId ?? 0, discordChannelName: config?.channelName ?? '',
});

export const toDiscordConfig = ({ discord, discordMessage, discordChannel, discordChannelName }: DiscordForm) => (
  discord ? {
    ...(discordMessage.trim() ? { message: discordMessage } : {}),
    ...(discordChannel ? { channelId: discordChannel } : {}),
    ...(discordChannelName ? { channelName: discordChannelName } : {}),
  } : undefined
);

/** With a message of its own for Discord, the chat answer may be empty. */
export const onlyDiscordAllowed = ({ discord, discordMessage }: DiscordForm): boolean => discord && !!discordMessage.trim();
