import type { DiscordConfig } from '../domain/discord';
import { sanitizeChatMessageText } from '../utils/chatMessage';

/** As it is stored: an empty message and no channel are left out. */
export const normalizeDiscordConfig = ({ message = '', channelId }: DiscordConfig): DiscordConfig => {
  const text = sanitizeChatMessageText(message).trim();
  return { ...(text ? { message: text } : {}), ...(channelId ? { channelId } : {}) };
};
