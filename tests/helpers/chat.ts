import type tmi from 'tmi.js';
import { vi } from 'vitest';

export const createFakeChat = () => {
  const say = vi.fn<(channel: string, message: string) => Promise<[string]>>(async (channel) => [channel]);
  const client = { say } as unknown as tmi.Client;
  return {
    client,
    say,
    messages: (): string[] => say.mock.calls.map(([, message]) => message),
    clear: () => say.mockClear(),
  };
};

export type FakeChat = ReturnType<typeof createFakeChat>;

export const TAGS = {
  broadcaster: {
    username: 'streamer',
    'display-name': 'Streamer',
    'user-id': '1001',
    badges: { broadcaster: '1' },
  },
  bot: {
    username: 'botty',
    'display-name': 'Botty',
    'user-id': '2002',
  },
  mod: {
    username: 'moddy',
    'display-name': 'Moddy',
    'user-id': '3003',
    mod: true,
    badges: { moderator: '1' },
  },
  vip: {
    username: 'vippy',
    'display-name': 'Vippy',
    'user-id': '4004',
    badges: { vip: '1' },
  },
  subscriber: {
    username: 'subby',
    'display-name': 'Subby',
    'user-id': '5005',
    subscriber: true,
    badges: { subscriber: '12' },
  },
  viewer: {
    username: 'viewer',
    'display-name': 'Viewer',
    'user-id': '6006',
  },
} satisfies Record<string, tmi.ChatUserstate>;
