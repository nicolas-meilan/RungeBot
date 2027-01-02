import { discordSchema } from '@runge-bot/contracts/discord';
import { channelPath, useChannelQuery } from '../resources';

/** The saved Discord channels of a channel and its settings. */
export const useDiscord = (channelId: string, enabled = true) => (
  useChannelQuery(channelId, 'discord', channelPath(channelId, 'discord'), discordSchema, { enabled })
);

/** What a form keeps of the Discord part of a command or an event. */
export interface DiscordForm {
  discord: boolean;
  discordMessage: string;
  /** 0: the first channel. */
  discordChannel: number;
}

export const toDiscordForm = (config?: { message?: string; channelId?: number }): DiscordForm => ({
  discord: !!config, discordMessage: config?.message ?? '', discordChannel: config?.channelId ?? 0,
});

export const toDiscordConfig = ({ discord, discordMessage, discordChannel }: DiscordForm) => (
  discord ? {
    ...(discordMessage.trim() ? { message: discordMessage } : {}),
    ...(discordChannel ? { channelId: discordChannel } : {}),
  } : undefined
);

/** With a message of its own for Discord, the chat answer may be empty. */
export const onlyDiscordAllowed = ({ discord, discordMessage }: DiscordForm): boolean => discord && !!discordMessage.trim();
