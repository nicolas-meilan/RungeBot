import tmi from 'tmi.js';

import { ChatMessage, ChatUser } from '@runge-bot/core/domain/chat';

export const toChannelLogin = (channel: string): string => channel.trim().replace(/^#/, '').toLowerCase();

export const toChatUser = (tags: tmi.ChatUserstate): ChatUser => ({
  id: tags['user-id'] ?? '',
  username: (tags.username ?? '').toLowerCase(),
  displayName: tags['display-name'] || tags.username || '',
  isBroadcaster: Boolean(tags.badges?.broadcaster),
  isMod: Boolean(tags.mod || tags.badges?.moderator),
  isVip: Boolean(tags.badges?.vip),
  // Twitch shows the founder badge instead of the subscriber badge, and only while the sub is active.
  isSubscriber: Boolean(tags.subscriber || tags.badges?.subscriber || tags.badges?.founder),
  ...(/^#[0-9a-f]{6}$/i.test(tags.color ?? '') ? { color: tags.color } : {}),
});

export const toChatMessage = (
  channel: string,
  tags: tmi.ChatUserstate,
  text: string,
  self: boolean,
): ChatMessage => ({
  channel: toChannelLogin(channel),
  text,
  user: toChatUser(tags),
  self,
});
