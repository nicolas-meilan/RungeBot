import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '../../src/utils/logger';
import { TAGS } from '../helpers/chat';

const calls = vi.hoisted(() => [] as string[]);

const chatClient = vi.hoisted(() => ({ say: () => undefined }));
const chatService = vi.hoisted(() => ({
  handler: undefined as undefined | ((params: { channel: string; tags: object; message: string; self: boolean }) => unknown),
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
  startBot: vi.fn(),
  indexLoaded: vi.fn(),
}));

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
    const { setBotAccount } = await import('../../src/services/twitch/accounts');
    setBotAccount({ twitchId: '2002', twitchUsername: 'botty' });
    return (await import('../../src/bot')).default;
  };

  it('connects the chat, then starts the timers, the list expiration, and the Twitch events', async () => {
    const startBot = await loadBot();
    await startBot();
    expect(calls).toEqual(['chat', 'timers', 'lists', 'events']);
    expect(chatService.initialize).toHaveBeenCalledWith('botty', 'streamer', expect.any(Function));
    expect(timers.startChatTimers).toHaveBeenCalledWith(chatClient);
    expect(lists.startChatListExpiration).toHaveBeenCalledWith(chatClient);
  });

  it('sends trimmed chat messages to the command dispatcher', async () => {
    await (await loadBot())();
    await chatService.handler!({ channel: '#streamer', tags: TAGS.viewer, message: '  !Saludo  hola  ', self: false });
    expect(dispatcher.executeCommand).toHaveBeenCalledWith({
      chat: chatClient, channel: '#streamer', tags: TAGS.viewer, command: '!saludo', value: 'hola',
    });
    expect(ai.handleAiMention).not.toHaveBeenCalled();
  });

  it('sends mentions of the bot to the AI, unless they are commands', async () => {
    await (await loadBot())();
    await chatService.handler!({ channel: '#streamer', tags: TAGS.viewer, message: ' hola @Botty ', self: false });
    expect(ai.handleAiMention).toHaveBeenCalledWith(chatClient, '#streamer', TAGS.viewer, 'hola @Botty');
    expect(dispatcher.executeCommand).not.toHaveBeenCalled();

    await chatService.handler!({ channel: '#streamer', tags: TAGS.viewer, message: '!help @botty', self: false });
    expect(ai.handleAiMention).toHaveBeenCalledOnce();
    expect(dispatcher.executeCommand).toHaveBeenCalledOnce();
  });

  it('never sends the bot own messages to the AI', async () => {
    await (await loadBot())();
    await chatService.handler!({ channel: '#streamer', tags: TAGS.viewer, message: 'hola @botty', self: true });
    await chatService.handler!({ channel: '#streamer', tags: { ...TAGS.bot, username: 'BOTTY' }, message: 'hola @botty', self: false });
    expect(ai.handleAiMention).not.toHaveBeenCalled();
    expect(dispatcher.executeCommand).toHaveBeenCalledTimes(2);
  });
});

describe('index', () => {
  beforeEach(() => {
    vi.doMock('../../src/db/chatCommands', () => ({ initializeChatCommandRuntime: app.initializeChatCommandRuntime }));
    vi.doMock('../../src/bot', () => ({ default: app.startBot }));
    vi.doMock('../../src/services/obsViewsServer', () => ({ default: app.startObsViewsServer }));
    vi.doMock('../../src/Stream', () => ({ default: { shared: { initialize: app.streamInitialize } } }));
  });

  afterEach(() => {
    vi.doUnmock('../../src/db/chatCommands');
    vi.doUnmock('../../src/bot');
    vi.doUnmock('../../src/services/obsViewsServer');
    vi.doUnmock('../../src/Stream');
    process.exitCode = undefined;
  });

  it('loads the environment and starts the runtime, the stream state, the bot, and the OBS views', async () => {
    const dotenv = await import('dotenv');
    vi.mocked(dotenv.default.config).mockClear();
    app.startBot.mockResolvedValue(undefined);
    await import('../../src/index');
    await vi.waitFor(() => expect(app.startObsViewsServer).toHaveBeenCalled());
    expect(dotenv.default.config).toHaveBeenCalledOnce();
    expect(app.initializeChatCommandRuntime.mock.invocationCallOrder[0])
      .toBeLessThan(app.streamInitialize.mock.invocationCallOrder[0]);
    expect(app.streamInitialize.mock.invocationCallOrder[0]).toBeLessThan(app.startBot.mock.invocationCallOrder[0]);
    expect(process.exitCode).toBeUndefined();
  });

  it('logs a failing bot without stopping the OBS views', async () => {
    const error = new Error('chat down');
    app.startBot.mockRejectedValue(error);
    await import('../../src/index');
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Bot startup failed:', error));
    expect(app.startObsViewsServer).toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('logs a failing startup and starts nothing else', async () => {
    const error = new Error('db down');
    app.initializeChatCommandRuntime.mockRejectedValue(error);
    await import('../../src/index');
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Application startup failed:', error));
    expect(app.startBot).not.toHaveBeenCalled();
    expect(app.startObsViewsServer).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });
});

describe('start', () => {
  const originalArgv = process.argv;

  beforeEach(() => {
    vi.doMock('../../src/db/schema', () => ({ initializeDatabase: app.initializeDatabase }));
    vi.doMock('../../src/db/chatCommands', () => ({ initializeChatCommandPermissions: app.initializeChatCommandPermissions }));
    vi.doMock('../../src/services/twitch/auth', () => ({
      initializeBroadcastSession: app.initializeBroadcastSession,
      initializeBotSession: app.initializeBotSession,
    }));
    vi.doMock('../../src/index', () => {
      app.indexLoaded();
      return {};
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.argv = originalArgv;
    process.exitCode = undefined;
    vi.doUnmock('../../src/db/schema');
    vi.doUnmock('../../src/db/chatCommands');
    vi.doUnmock('../../src/services/twitch/auth');
    vi.doUnmock('../../src/index');
  });

  const runStart = async (username?: string) => {
    process.argv = ['node', 'start.js', ...(username === undefined ? [] : [username])];
    await import('../../src/start');
  };

  it('sets the broadcaster from the command line and starts everything in order', async () => {
    vi.stubEnv('BROADCAST_USERNAME', '');
    await runStart('@StreamerX');
    await vi.waitFor(() => expect(app.indexLoaded).toHaveBeenCalled());
    expect(process.env.BROADCAST_USERNAME).toBe('streamerx');
    const order = [
      app.initializeDatabase,
      app.initializeChatCommandPermissions,
      app.initializeBroadcastSession,
      app.initializeBotSession,
      app.indexLoaded,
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
    expect(app.initializeDatabase).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('stops when the broadcaster session cannot start', async () => {
    vi.stubEnv('BROADCAST_USERNAME', 'streamer');
    app.initializeBroadcastSession.mockRejectedValue(new Error('no login'));
    await runStart('streamer');
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(app.indexLoaded).not.toHaveBeenCalled();
  });
});
