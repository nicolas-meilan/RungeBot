import { vi } from 'vitest';
import type { ChatPort, ChatUser } from '@twitch-bot/core/domain/chat';

export const createFakeChat = () => {
  const say = vi.fn<ChatPort['say']>(async () => undefined);
  const client: ChatPort = { say };
  return {
    client,
    say,
    messages: (): string[] => say.mock.calls.map(([, message]) => message),
    clear: () => say.mockClear(),
  };
};

export type FakeChat = ReturnType<typeof createFakeChat>;

export const chatUser = (overrides: Partial<ChatUser> = {}): ChatUser => ({
  id: '',
  username: '',
  displayName: '',
  isBroadcaster: false,
  isMod: false,
  isVip: false,
  isSubscriber: false,
  ...overrides,
});

export const CHAT_USERS = {
  broadcaster: chatUser({ id: '1001', username: 'streamer', displayName: 'Streamer', isBroadcaster: true }),
  bot: chatUser({ id: '2002', username: 'botty', displayName: 'Botty' }),
  mod: chatUser({ id: '3003', username: 'moddy', displayName: 'Moddy', isMod: true }),
  vip: chatUser({ id: '4004', username: 'vippy', displayName: 'Vippy', isVip: true }),
  subscriber: chatUser({ id: '5005', username: 'subby', displayName: 'Subby', isSubscriber: true }),
  viewer: chatUser({ id: '6006', username: 'viewer', displayName: 'Viewer' }),
} satisfies Record<string, ChatUser>;
