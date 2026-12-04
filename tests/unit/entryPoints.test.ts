import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '../../src/utils/logger';
import { createTestChannel } from '../helpers/app';
import type { Repositories } from '../../src/db/repositories';

const calls = vi.hoisted(() => [] as string[]);

const chatClient = vi.hoisted(() => ({ say: () => undefined }));
const wiring = vi.hoisted(() => ({
  connections: [] as { args: unknown[]; joined: [string, unknown][] }[],
  runtimes: [] as { args: unknown[]; handleMessage: () => undefined }[],
  connect: vi.fn(async () => undefined),
  start: vi.fn(async () => undefined),
}));
vi.mock('../../src/services/twitch/chatConnection', () => ({
  ChatConnection: class {
    chat = chatClient;

    joined: [string, unknown][] = [];

    constructor(...args: unknown[]) {
      wiring.connections.push({ args, joined: this.joined });
    }

    join(name: string, handler: unknown) { this.joined.push([name, handler]); }

    async connect() {
      calls.push('chat');
      await wiring.connect();
    }
  },
}));
vi.mock('../../src/runtime/channelRuntime', () => ({
  ChannelRuntime: class {
    handleMessage = () => undefined;

    constructor(...args: unknown[]) {
      wiring.runtimes.push({ args, handleMessage: this.handleMessage });
    }

    async start() {
      calls.push('runtime');
      await wiring.start();
    }
  },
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
  wiring.connections.splice(0);
  wiring.runtimes.splice(0);
  for (const mock of [wiring.connect, wiring.start, ...Object.values(app)]) {
    mock.mockReset();
  }
  vi.mocked(logger.error).mockClear();
});

describe('bot', () => {
  it("connects the bot to the channel's chat, then starts the channel runtime", async () => {
    const startBot = (await import('../../src/bot')).default;
    const running = await startBot(channel);
    expect(calls).toEqual(['chat', 'runtime']);
    expect(wiring.connections).toHaveLength(1);
    expect(wiring.connections[0].args).toEqual(['botty', repos]);
    expect(wiring.runtimes).toHaveLength(1);
    expect(wiring.runtimes[0].args).toEqual([channel, chatClient]);
    expect(wiring.connections[0].joined).toEqual([['streamer', wiring.runtimes[0].handleMessage]]);
    expect(running.runtime).toBeDefined();
    expect(running.connection.chat).toBe(chatClient);
  });

  it('does not start the runtime when the chat connection fails', async () => {
    wiring.connect.mockRejectedValue(new Error('no chat'));
    const startBot = (await import('../../src/bot')).default;
    await expect(startBot(channel)).rejects.toThrow('no chat');
    expect(wiring.start).not.toHaveBeenCalled();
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
