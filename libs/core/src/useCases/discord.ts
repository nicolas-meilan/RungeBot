import type { DiscordConfig } from '../domain/discord';
import { sanitizeChatMessageText } from '../utils/chatMessage';

/** As it is stored: an empty message and no channel are left out. */
export const normalizeDiscordConfig = ({ message = '', channelId, channelName = '' }: DiscordConfig): DiscordConfig => {
  const text = sanitizeChatMessageText(message).trim();
  const name = sanitizeChatMessageText(channelName).trim().replace(/^#\s*/, '');
  return { ...(text ? { message: text } : {}), ...(channelId ? { channelId } : {}), ...(name ? { channelName: name } : {}) };
};

/** For export files: the IDs of the Discord channels are each installation's, so the message and the name travel. */
export const portableDiscordConfig = ({ message, channelName }: DiscordConfig): DiscordConfig => (
  { ...(message ? { message } : {}), ...(channelName ? { channelName } : {}) }
);
