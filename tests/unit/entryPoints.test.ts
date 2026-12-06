import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@twitch-bot/core/utils/logger';
import type { Repositories } from '@twitch-bot/core/domain/ports';

const app = vi.hoisted(() => ({
  initializeChatCommandRuntime: vi.fn(),
  initializeChatCommandPermissions: vi.fn(),
  migrateDatabase: vi.fn(),
  loadSupervisor: vi.fn(),
  supervisorStart: vi.fn(),
  supervisorStop: vi.fn(),
  startObsViewsServer: vi.fn(),
  startBotEventsServer: vi.fn(),
  stopBotEventsServer: vi.fn(),
  closeObsViewsServer: vi.fn(),
  startApplication: vi.fn(),
  stopApplication: vi.fn(),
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
const db = { close: app.closeDatabase };

beforeEach(() => {
  vi.resetModules();
  for (const mock of Object.values(app)) mock.mockReset();
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
});

describe('index', () => {
  const supervisor = { channelNames: ['streamer', 'other'], start: app.supervisorStart, stop: app.supervisorStop };
  const obsViewsServer = {
    get listening() { return true; },
    close: (callback: () => void) => { app.closeObsViewsServer(); callback(); },
  };

  beforeEach(() => {
    vi.doMock('../../apps/bot/src/runtime/botSupervisor', () => ({ BotSupervisor: { load: app.loadSupervisor } }));
    vi.doMock('../../apps/bot/src/services/obsViewsServer', () => ({ default: app.startObsViewsServer }));
    vi.doMock('../../apps/bot/src/services/botEvents', () => ({
      BotEventsServer: class {
        public readonly start = app.startBotEventsServer;
        public readonly stop = app.stopBotEventsServer;
      },
    }));
    app.loadSupervisor.mockResolvedValue(supervisor);
    app.supervisorStart.mockResolvedValue(undefined);
    app.startObsViewsServer.mockReturnValue(obsViewsServer);
  });

  afterEach(() => {
    vi.doUnmock('../../apps/bot/src/runtime/botSupervisor');
    vi.doUnmock('../../apps/bot/src/services/obsViewsServer');
    vi.doUnmock('../../apps/bot/src/services/botEvents');
    process.exitCode = undefined;
  });

  it('starts nothing when it is imported', async () => {
    await import('../../apps/bot/src/index');
    expect(app.initializeChatCommandRuntime).not.toHaveBeenCalled();
    expect(app.loadSupervisor).not.toHaveBeenCalled();
  });

  it('starts the command runtime, every ready channel, the overlay events server, and the OBS views', async () => {
    const { startApplication } = await import('../../apps/bot/src/index');
    const application = await startApplication(repos);
    expect(application.channels).toEqual(['streamer', 'other']);
    expect(app.loadSupervisor).toHaveBeenCalledWith(repos, expect.objectContaining({ start: app.startBotEventsServer }));
    expect(app.supervisorStart).toHaveBeenCalledOnce();
    expect(app.startBotEventsServer).toHaveBeenCalledOnce();
    expect(app.startObsViewsServer).toHaveBeenCalledOnce();
    expect(app.initializeChatCommandRuntime.mock.invocationCallOrder[0])
      .toBeLessThan(app.loadSupervisor.mock.invocationCallOrder[0]);
    expect(process.exitCode).toBeUndefined();
  });

  it('stops the channels and closes both overlay servers', async () => {
    const { startApplication } = await import('../../apps/bot/src/index');
    const application = await startApplication(repos);
    await application.stop();
    expect(app.supervisorStop).toHaveBeenCalledOnce();
    expect(app.stopBotEventsServer).toHaveBeenCalledOnce();
    expect(app.closeObsViewsServer).toHaveBeenCalledOnce();
  });

  it('stops without an OBS views server when it could not start', async () => {
    app.startObsViewsServer.mockReturnValue(undefined);
    const { startApplication } = await import('../../apps/bot/src/index');
    await expect((await startApplication(repos)).stop()).resolves.toBeUndefined();
    expect(app.closeObsViewsServer).not.toHaveBeenCalled();
  });

  it('logs a failing channel startup without stopping the OBS views', async () => {
    const error = new Error('chat down');
    app.supervisorStart.mockRejectedValue(error);
    const { startApplication } = await import('../../apps/bot/src/index');
    await startApplication(repos);
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Bot startup failed:', error));
    expect(app.startObsViewsServer).toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it.each([
    ['the command runtime', () => app.initializeChatCommandRuntime.mockRejectedValue(new Error('db down')), 'db down'],
    ['there is no ready channel', () => app.loadSupervisor.mockRejectedValue(new Error('No channel is ready')), 'No channel is ready'],
  ])('rejects and starts nothing else when %s fails', async (_case, fail, message) => {
    fail();
    const { startApplication } = await import('../../apps/bot/src/index');
    await expect(startApplication(repos)).rejects.toThrow(message);
    expect(app.supervisorStart).not.toHaveBeenCalled();
    expect(app.startBotEventsServer).not.toHaveBeenCalled();
    expect(app.startObsViewsServer).not.toHaveBeenCalled();
  });
});

describe('start', () => {
  const originalArgv = process.argv;
  let signalHandlers: Map<string, () => void>;

  beforeEach(() => {
    vi.doMock('@twitch-bot/db', () => ({ openDatabase: app.openDatabase }));
    vi.doMock('@twitch-bot/db/migrate', () => ({ migrateDatabase: app.migrateDatabase }));
    vi.doMock('@twitch-bot/db/repositories', () => ({ createRepositories: app.createRepositories }));
    vi.doMock('../../apps/bot/src/index', () => ({ startApplication: app.startApplication }));
    app.openDatabase.mockResolvedValue(db);
    app.createRepositories.mockReturnValue(repos);
    app.startApplication.mockResolvedValue({ channels: ['streamer'], stop: app.stopApplication });
    signalHandlers = new Map();
    vi.spyOn(process, 'once').mockImplementation(((signal: string, handler: () => void) => {
      signalHandlers.set(signal, handler);
      return process;
    }) as typeof process.once);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.argv = originalArgv;
    process.exitCode = undefined;
    vi.mocked(process.once).mockRestore();
    vi.doUnmock('@twitch-bot/db');
    vi.doUnmock('@twitch-bot/db/migrate');
    vi.doUnmock('@twitch-bot/db/repositories');
    vi.doUnmock('../../apps/bot/src/index');
  });

  const runStart = async (...args: string[]) => {
    process.argv = ['node', 'start.js', ...args];
    await import('../../apps/bot/src/start');
  };

  const started = () => vi.waitFor(() => expect(signalHandlers.size).toBe(2));

  it('starts every ready channel, in order', async () => {
    await runStart();
    await started();
    expect(app.migrateDatabase).toHaveBeenCalledWith(db);
    expect(app.createRepositories).toHaveBeenCalledWith(db);
    expect(app.startApplication).toHaveBeenCalledWith(repos);
    expect(app.closeDatabase).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith('Running channels: streamer');
    const order = [app.openDatabase, app.migrateDatabase, app.initializeChatCommandPermissions, app.startApplication]
      .map((mock) => mock.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((first, second) => first - second));
  });

  it('rejects arguments before opening the database, pointing to channel:add', async () => {
    await runStart('streamer');
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(console.error).toHaveBeenCalledWith('Application startup failed:', new Error(
      'Usage: yarn start. It starts every channel that is ready; add a channel with yarn channel:add <broadcaster> <bot>.',
    ));
    expect(app.openDatabase).not.toHaveBeenCalled();
  });

  it('does not start without a valid configuration, and says what to fix', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'short');
    await runStart();
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(console.error).toHaveBeenCalledWith(
      'Application startup failed:',
      expect.stringContaining('ENCRYPTION_KEY must have at least 32 characters'),
    );
    expect(app.openDatabase).not.toHaveBeenCalled();
  });

  it.each([
    ['the permissions', () => app.initializeChatCommandPermissions.mockRejectedValue(new Error('db down'))],
    ['the application', () => app.startApplication.mockRejectedValue(new Error('No channel is ready'))],
  ])('closes the database and stops when %s cannot start', async (_case, fail) => {
    fail();
    await runStart();
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(app.closeDatabase).toHaveBeenCalledOnce();
    expect(signalHandlers.size).toBe(0);
  });

  it('stops the application and closes the database once on SIGTERM or SIGINT', async () => {
    await runStart();
    await started();
    signalHandlers.get('SIGTERM')!();
    signalHandlers.get('SIGINT')!();
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Bot stopped.'));
    expect(logger.info).toHaveBeenCalledWith('SIGTERM received. Stopping the bot...');
    expect(app.stopApplication).toHaveBeenCalledOnce();
    expect(app.closeDatabase).toHaveBeenCalledOnce();
    expect(app.stopApplication.mock.invocationCallOrder[0]).toBeLessThan(app.closeDatabase.mock.invocationCallOrder[0]);
  });

  it('still closes the database when stopping fails, and reports it', async () => {
    const error = new Error('stuck');
    app.stopApplication.mockRejectedValue(error);
    await runStart();
    await started();
    signalHandlers.get('SIGINT')!();
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Shutdown failed:', error));
    expect(app.closeDatabase).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(1);
  });
});
