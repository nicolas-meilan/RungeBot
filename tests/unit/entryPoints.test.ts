import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '../../src/utils/logger';
import { CHAT_USERS } from '../helpers/chat';
import type { ChatMessage } from '../../src/domain/chat';
import { createTestChannel } from '../helpers/app';
import type { Repositories } from '../../src/db/repositories';

const calls = vi.hoisted(() => [] as string[]);

const chatClient = vi.hoisted(() => ({ say: () => undefined }));
const chatService = vi.hoisted(() => ({
  handler: undefined as undefined | ((message: ChatMessage) => unknown),
  initialize: vi.fn(),
}));
vi.mock('../../src/services/twitch/TwitchChatService', () => ({
  default: {
    chat: chatClient,
    initialize: (...args: unknown[]) => {
      calls.push('chat');
      chatService.handler = args[2] as typeof chatService.handler;
      return chatService.initialize(...args);
    },
  },
}));
const events = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock('../../src/services/twitch/events', () => ({ default: (...args: unknown[]) => { calls.push('events'); return events.connect(...args); } }));
const timers = vi.hoisted(() => ({ startChatTimers: vi.fn(async () => { calls.push('timers'); }) }));
vi.mock('../../src/services/chatTimers', () => timers);
const lists = vi.hoisted(() => ({ startChatListExpiration: vi.fn(() => { calls.push('lists'); }) }));
vi.mock('../../src/services/chatListExpiration', () => lists);
const dispatcher = vi.hoisted(() => ({ executeCommand: vi.fn(async () => []) }));
vi.mock('../../src/commandDispatcher', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/commandDispatcher')>()),
  executeCommand: dispatcher.executeCommand,
}));
const ai = vi.hoisted(() => ({ handleAiMention: vi.fn(async () => undefined) }));
vi.mock('../../src/services/aiService/aiService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/services/aiService/aiService')>()),
  handleAiMention: ai.handleAiMention,
}));

const app = vi.hoisted(() => ({
  initializeChatCommandRuntime: vi.fn(),
  initializeChatCommandPermissions: vi.fn(),
  initializeDatabase: vi.fn(),
  initializeBroadcastSession: vi.fn(),
  initializeBotSession: vi.fn(),
  streamInitialize: vi.fn(),
  startObsViewsServer: vi.fn(),
  startBotEventsServer: vi.fn(),
  startBot: vi.fn(),
  startApplication: vi.fn(),
  loadChannelContext: vi.fn(),
  openDatabase: vi.fn(),
  closeDatabase: vi.fn(),
  createRepositories: vi.fn(),
}));

const repos = {
  chatCommands: {
    initializeChatCommandRuntime: app.initializeChatCommandRuntime,
    initializeChatCommandPermissions: app.initializeChatCommandPermissions,
  },
} as unknown as Repositories;
const channel = createTestChannel({ repos });
const db = { close: app.closeDatabase };

beforeEach(() => {
  vi.resetModules();
  calls.splice(0);
  for (const mock of [chatService.initialize, events.connect, dispatcher.executeCommand, ai.handleAiMention, ...Object.values(app)]) {
    mock.mockReset();
  }
  vi.mocked(logger.error).mockClear();
});

describe('bot', () => {
  const loadBot = async () => {
    const startBot = (await import('../../src/bot')).default;
    return () => startBot(channel);
  };

  it('connects the chat, then starts the timers, the list expiration, and the Twitch events', async () => {
    const startBot = await loadBot();
    await startBot();
    expect(calls).toEqual(['chat', 'timers', 'lists', 'events']);
    expect(chatService.initialize).toHaveBeenCalledWith('botty', 'streamer', expect.any(Function), repos);
    expect(timers.startChatTimers).toHaveBeenCalledWith(chatClient, channel);
    expect(lists.startChatListExpiration).toHaveBeenCalledWith(chatClient, channel);
    expect(events.connect).toHaveBeenCalledWith(channel);
  });

  it('sends trimmed chat messages to the command dispatcher', async () => {
    await (await loadBot())();
    await chatService.handler!({ channel: 'streamer', user: CHAT_USERS.viewer, text: '  !Saludo  hola  ', self: false });
    expect(dispatcher.executeCommand).toHaveBeenCalledWith({
      chat: chatClient, channel, user: CHAT_USERS.viewer, command: '!saludo', value: 'hola',
    });
    expect(ai.handleAiMention).not.toHaveBeenCalled();
  });

  it('sends mentions of the bot to the AI, unless they are commands', async () => {
    await (await loadBot())();
    await chatService.handler!({ channel: 'streamer', user: CHAT_USERS.viewer, text: ' hola @Botty ', self: false });
    expect(ai.handleAiMention).toHaveBeenCalledWith(chatClient, channel, CHAT_USERS.viewer, 'hola @Botty');
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();

    await chatService.handler!({ channel: 'streamer', user: CHAT_USERS.viewer, text: '!help @botty', self: false });
    expect(ai.handleAiMention).toHaveBeenCalledOnce();
    expect(dispatcher.executeCommand).toHaveBeenCalledOnce();
  });

  it('never sends the bot own messages to the AI', async () => {
    await (await loadBot())();
    await chatService.handler!({ channel: 'streamer', user: CHAT_USERS.viewer, text: 'hola @botty', self: true });
    await chatService.handler!({ channel: 'streamer', user: { ...CHAT_USERS.bot, username: 'BOTTY' }, text: 'hola @botty', self: false });
    expect(ai.handleAiMention).not.toHaveBeenCalled();
    expect(dispatcher.executeCommand).toHaveBeenCalledTimes(2);
  });
});

describe('index', () => {
  beforeEach(() => {
    vi.doMock('../../src/bot', () => ({ default: app.startBot }));
    vi.doMock('../../src/services/obsViewsServer', () => ({ default: app.startObsViewsServer }));
    vi.doMock('../../src/services/botEvents', () => ({ startBotEventsServer: app.startBotEventsServer }));
    vi.doMock('../../src/services/twitch/streamStatus', () => ({ initializeStreamStatus: app.streamInitialize }));
  });

  afterEach(() => {
    vi.doUnmock('../../src/bot');
    vi.doUnmock('../../src/services/obsViewsServer');
    vi.doUnmock('../../src/services/botEvents');
    vi.doUnmock('../../src/services/twitch/streamStatus');
    process.exitCode = undefined;
  });

  it('starts nothing when it is imported', async () => {
    await import('../../src/index');
    expect(app.initializeChatCommandRuntime).not.toHaveBeenCalled();
    expect(app.startBot).not.toHaveBeenCalled();
  });

  it('starts the runtime, the stream state, the bot, the overlay events server, and the OBS views', async () => {
    app.startBot.mockResolvedValue(undefined);
    const { startApplication } = await import('../../src/index');
    await startApplication(channel);
    expect(app.streamInitialize).toHaveBeenCalledWith(channel);
    expect(app.startBot).toHaveBeenCalledWith(channel);
    expect(app.startBotEventsServer).toHaveBeenCalledOnce();
    expect(app.startObsViewsServer).toHaveBeenCalled();
    expect(app.initializeChatCommandRuntime.mock.invocationCallOrder[0])
      .toBeLessThan(app.streamInitialize.mock.invocationCallOrder[0]);
    expect(app.streamInitialize.mock.invocationCallOrder[0]).toBeLessThan(app.startBot.mock.invocationCallOrder[0]);
    expect(process.exitCode).toBeUndefined();
  });

  it('logs a failing bot without stopping the OBS views', async () => {
    const error = new Error('chat down');
    app.startBot.mockRejectedValue(error);
    const { startApplication } = await import('../../src/index');
    await startApplication(channel);
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Bot startup failed:', error));
    expect(app.startObsViewsServer).toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('rejects a failing startup and starts nothing else', async () => {
    const error = new Error('db down');
    app.initializeChatCommandRuntime.mockRejectedValue(error);
    const { startApplication } = await import('../../src/index');
    await expect(startApplication(channel)).rejects.toBe(error);
    expect(app.startBot).not.toHaveBeenCalled();
    expect(app.startBotEventsServer).not.toHaveBeenCalled();
    expect(app.startObsViewsServer).not.toHaveBeenCalled();
  });
});

describe('start', () => {
  const originalArgv = process.argv;

  beforeEach(() => {
    vi.doMock('../../src/db/index', () => ({ openDatabase: app.openDatabase }));
    vi.doMock('../../src/db/schema', () => ({ initializeDatabase: app.initializeDatabase }));
    vi.doMock('../../src/db/repositories', () => ({ createRepositories: app.createRepositories }));
    app.openDatabase.mockResolvedValue(db);
    app.createRepositories.mockReturnValue(repos);
    vi.doMock('../../src/services/twitch/auth', () => ({
      initializeBroadcastSession: app.initializeBroadcastSession,
      initializeBotSession: app.initializeBotSession,
    }));
    vi.doMock('../../src/index', () => ({ startApplication: app.startApplication }));
    vi.doMock('../../src/services/channelContext', () => ({ loadChannelContext: app.loadChannelContext }));
    app.loadChannelContext.mockResolvedValue(channel);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.argv = originalArgv;
    process.exitCode = undefined;
    vi.doUnmock('../../src/db/index');
    vi.doUnmock('../../src/db/schema');
    vi.doUnmock('../../src/db/repositories');
    vi.doUnmock('../../src/services/twitch/auth');
    vi.doUnmock('../../src/index');
    vi.doUnmock('../../src/services/channelContext');
  });

  const runStart = async (username?: string) => {
    process.argv = ['node', 'start.js', ...(username === undefined ? [] : [username])];
    await import('../../src/start');
  };

  it('sets the broadcaster from the command line and starts everything in order', async () => {
    await runStart('@StreamerX');
    await vi.waitFor(() => expect(app.startApplication).toHaveBeenCalled());
    expect(app.initializeDatabase).toHaveBeenCalledWith(db);
    expect(app.createRepositories).toHaveBeenCalledWith(db);
    expect(app.initializeBroadcastSession).toHaveBeenCalledWith(repos);
    expect(app.initializeBotSession).toHaveBeenCalledWith(repos);
    expect(app.loadChannelContext).toHaveBeenCalledWith(repos, 'streamerx');
    expect(app.startApplication).toHaveBeenCalledWith(channel);
    expect(app.closeDatabase).not.toHaveBeenCalled();
    const { getBroadcasterUsername } = await import('../../src/config/activeChannel');
    expect(getBroadcasterUsername()).toBe('streamerx');
    expect(process.env.BROADCAST_USERNAME).toBeUndefined();
    const order = [
      app.openDatabase,
      app.initializeDatabase,
      app.initializeChatCommandPermissions,
      app.initializeBroadcastSession,
      app.initializeBotSession,
      app.loadChannelContext,
      app.startApplication,
    ]
      .map((mock) => mock.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((first, second) => first - second));
  });

  it('requires a valid username', async () => {
    await runStart();
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledWith(
      'Application startup failed:',
      new Error('Usage: yarn start <twitch-username>. Usernames may include an optional leading @.'),
    ));
    expect(app.openDatabase).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('does not start without a valid configuration, and says what to fix', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'short');
    await runStart('streamer');
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(console.error).toHaveBeenCalledWith(
      'Application startup failed:',
      expect.stringContaining('ENCRYPTION_KEY must have at least 32 characters'),
    );
    expect(app.openDatabase).not.toHaveBeenCalled();
  });

  it('stops and closes the database when the broadcaster session cannot start', async () => {
    app.initializeBroadcastSession.mockRejectedValue(new Error('no login'));
    await runStart('streamer');
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(app.startApplication).not.toHaveBeenCalled();
    expect(app.closeDatabase).toHaveBeenCalledOnce();
  });
});
