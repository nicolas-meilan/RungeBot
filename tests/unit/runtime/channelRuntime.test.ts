import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_USERS } from '../../helpers/chat';
import { createTestChannel } from '../../helpers/app';
import type { ChatPort } from '@runge-bot/core/domain/chat';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { ChannelSettings, DEFAULT_CHANNEL_SETTINGS } from '@runge-bot/core/domain/settings';

const parts = vi.hoisted(() => ({
  calls: [] as string[],
  instances: [] as { kind: string; args: unknown[] }[],
}));

const { fakePart } = vi.hoisted(() => ({
  fakePart: (kind: string) => class {
    reload = vi.fn(async () => undefined);

    constructor(...args: unknown[]) {
      parts.instances.push({ kind, args });
    }

    async start() { parts.calls.push(`start ${kind}`); }

    stop() { parts.calls.push(`stop ${kind}`); }
  },
}));

vi.mock('@runge-bot/core/services/chatTimers', () => ({ ChatTimerScheduler: fakePart('timers') }));
vi.mock('@runge-bot/core/services/chatListExpiration', () => ({ ChatListExpiration: fakePart('lists') }));
vi.mock('@runge-bot/twitch/events', () => ({ EventSubConnection: fakePart('events') }));
const dispatcher = vi.hoisted(() => ({ executeCommand: vi.fn(async () => []) }));
vi.mock('@runge-bot/core/commandDispatcher', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@runge-bot/core/commandDispatcher')>()),
  executeCommand: dispatcher.executeCommand,
}));
const reactions = vi.hoisted(() => ({ handle: vi.fn(async () => undefined) }));
vi.mock('@runge-bot/core/services/chatReactions', () => ({ ChatReactions: class { handle = reactions.handle; } }));
const ai = vi.hoisted(() => ({ handleAiMention: vi.fn(async () => undefined) }));
vi.mock('@runge-bot/core/services/aiService/aiService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@runge-bot/core/services/aiService/aiService')>()),
  handleAiMention: ai.handleAiMention,
}));

import { ChannelRuntime } from '../../../apps/server/src/runtime/channelRuntime';

const chat: ChatPort = { say: async () => undefined };

beforeEach(() => {
  parts.calls.splice(0);
  parts.instances.splice(0);
  dispatcher.executeCommand.mockClear();
  ai.handleAiMention.mockClear();
  reactions.handle.mockClear();
});

/** Repositories with only the channel settings, with an AI server unless overridden. */
const settingsRepos = (settings: Partial<ChannelSettings> = {}) => ({
  channelSettings: {
    getChannelSettings: () => ({ ...DEFAULT_CHANNEL_SETTINGS, aiUrl: 'https://ai.test', ...settings }),
  },
}) as unknown as Repositories;

const message = (text: string, user = CHAT_USERS.viewer, self = false) => ({ channel: 'streamer', user, text, self });

describe('ChannelRuntime', () => {
  it('builds its timers, list expiration, and EventSub connection for its channel and chat', () => {
    const channel = createTestChannel();
    new ChannelRuntime(channel, chat);
    expect(parts.instances).toEqual([
      { kind: 'timers', args: [chat, channel] },
      { kind: 'lists', args: [chat, channel] },
      { kind: 'events', args: [channel, chat] },
    ]);
  });

  it('lets the admin commands reload its timers through the channel', async () => {
    const channel = createTestChannel();
    const before = channel.timers;
    new ChannelRuntime(channel, chat);
    expect(channel.timers).not.toBe(before);
    await channel.timers.reload();
    expect(vi.mocked(channel.timers.reload)).toHaveBeenCalledOnce();
  });

  it('starts the timers, the list expiration, and the EventSub connection in order, and stops them', async () => {
    const runtime = new ChannelRuntime(createTestChannel(), chat);
    await runtime.start();
    runtime.stop();
    expect(parts.calls).toEqual([
      'start timers', 'start lists', 'start events',
      'stop timers', 'stop lists', 'stop events',
    ]);
  });

  it('sends trimmed chat messages to the command dispatcher', async () => {
    const channel = createTestChannel({ repos: settingsRepos() });
    const runtime = new ChannelRuntime(channel, chat);
    await runtime.handleMessage(message('  !Saludo  hola  '));
    expect(dispatcher.executeCommand).toHaveBeenCalledWith({
      chat, channel, user: CHAT_USERS.viewer, command: '!saludo', value: 'hola',
    });
    expect(ai.handleAiMention).not.toHaveBeenCalled();
  });

  it('runs only the messages that start with the command prefix', async () => {
    const runtime = new ChannelRuntime(createTestChannel({ repos: settingsRepos() }), chat);
    await runtime.handleMessage(message('saludo hola'));
    await runtime.handleMessage(message('hola !saludo'));
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();
  });

  it('uses the prefix of the channel, and passes the command with ! to the dispatcher', async () => {
    const channel = createTestChannel({ repos: settingsRepos({ commandPrefix: '?' }) });
    const runtime = new ChannelRuntime(channel, chat);
    await runtime.handleMessage(message('!saludo hola'));
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();

    await runtime.handleMessage(message('?Saludo hola @botty'));
    expect(dispatcher.executeCommand).toHaveBeenCalledWith({
      chat, channel, user: CHAT_USERS.viewer, command: '!saludo', value: 'hola @botty',
    });
    expect(ai.handleAiMention).not.toHaveBeenCalled();

    await runtime.handleMessage(message('!hola @botty'));
    expect(ai.handleAiMention).toHaveBeenCalledOnce();
  });

  it('sends mentions of the bot to the AI, unless they are commands', async () => {
    const channel = createTestChannel({ repos: settingsRepos() });
    const runtime = new ChannelRuntime(channel, chat);
    await runtime.handleMessage(message(' hola @Botty '));
    expect(ai.handleAiMention).toHaveBeenCalledWith(expect.anything(), chat, channel, CHAT_USERS.viewer, 'hola @Botty');
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();

    await runtime.handleMessage(message('!help @botty'));
    expect(ai.handleAiMention).toHaveBeenCalledOnce();
    expect(dispatcher.executeCommand).toHaveBeenCalledOnce();
  });

  it('looks for a reaction only in messages that are neither commands nor mentions of the bot, and never in its own', async () => {
    const runtime = new ChannelRuntime(createTestChannel({ repos: settingsRepos() }), chat);
    await runtime.handleMessage(message('!hola'));
    await runtime.handleMessage(message('hola @botty'));
    await runtime.handleMessage(message('hola', CHAT_USERS.viewer, true));
    await runtime.handleMessage(message('hola', CHAT_USERS.bot));
    expect(reactions.handle).not.toHaveBeenCalled();

    await runtime.handleMessage(message('  hola a todos '));
    expect(reactions.handle).toHaveBeenCalledExactlyOnceWith(CHAT_USERS.viewer, 'hola a todos');
    expect(dispatcher.executeCommand).toHaveBeenCalledOnce();
  });

  it('never sends the bot own messages to the AI', async () => {
    const runtime = new ChannelRuntime(createTestChannel({ repos: settingsRepos() }), chat);
    await runtime.handleMessage(message('hola @botty', CHAT_USERS.viewer, true));
    await runtime.handleMessage(message('hola @botty', { ...CHAT_USERS.bot, username: 'BOTTY' }));
    expect(ai.handleAiMention).not.toHaveBeenCalled();
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();
  });

  it('treats the broadcaster as a viewer when they are their own bot, except for what the bot sent', async () => {
    const channel = createTestChannel({ bot: { twitchId: '1001', twitchUsername: 'streamer' }, repos: settingsRepos() });
    const runtime = new ChannelRuntime(channel, chat);
    await runtime.handleMessage(message('hola @streamer', CHAT_USERS.broadcaster));
    expect(ai.handleAiMention).toHaveBeenCalledWith(expect.anything(), chat, channel, CHAT_USERS.broadcaster, 'hola @streamer');

    await runtime.handleMessage(message('hola @streamer', CHAT_USERS.broadcaster, true));
    expect(ai.handleAiMention).toHaveBeenCalledOnce();
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();
  });

  it('keeps one AI session per channel', async () => {
    const first = new ChannelRuntime(createTestChannel({ repos: settingsRepos() }), chat);
    const second = new ChannelRuntime(createTestChannel({ name: 'other', repos: settingsRepos() }), chat);
    await first.handleMessage(message('hola @botty'));
    await first.handleMessage(message('otra @botty'));
    await second.handleMessage(message('hola @botty'));
    const [[firstSession], [sameSession], [secondSession]] = ai.handleAiMention.mock.calls as unknown as unknown[][];
    expect(sameSession).toBe(firstSession);
    expect(secondSession).not.toBe(firstSession);
  });

  it('sends nothing to the AI in a channel without an AI server, and uses the trigger of the channel', async () => {
    await new ChannelRuntime(createTestChannel({ repos: settingsRepos({ aiUrl: '' }) }), chat).handleMessage(message('hola @botty'));
    expect(ai.handleAiMention).not.toHaveBeenCalled();
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();

    const runtime = new ChannelRuntime(createTestChannel({ repos: settingsRepos({ aiTrigger: 'hey' }) }), chat);
    await runtime.handleMessage(message('hola @botty'));
    expect(ai.handleAiMention).not.toHaveBeenCalled();
    await runtime.handleMessage(message('HEY qué onda'));
    expect(ai.handleAiMention).toHaveBeenCalledOnce();
  });
});
