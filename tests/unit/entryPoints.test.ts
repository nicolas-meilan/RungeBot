import net, { type AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { WebSocket as WsClient } from 'ws';
import logger from '@runge-bot/core/utils/logger';
import type { ChannelOverlays } from '@runge-bot/core/domain/channel';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { RunningApplication } from '../../apps/server/src/index';

const app = vi.hoisted(() => ({
  initializeChatCommandRuntime: vi.fn(),
  initializeChatCommandPermissions: vi.fn(),
  migrateDatabase: vi.fn(),
  loadSupervisor: vi.fn(),
  supervisorStart: vi.fn(),
  supervisorStop: vi.fn(),
  startApplication: vi.fn(),
  stopApplication: vi.fn(),
  openDatabase: vi.fn(),
  closeDatabase: vi.fn(),
  createRepositories: vi.fn(),
  removeUnusedOverlayFiles: vi.fn(),
}));

const OVERLAY_TOKEN = 'o'.repeat(43);
const repos = {
  chatCommands: {
    initializeChatCommandRuntime: app.initializeChatCommandRuntime,
    initializeChatCommandPermissions: app.initializeChatCommandPermissions,
  },
  channels: {
    getChannelIdByOverlayToken: async (token: string) => (token === OVERLAY_TOKEN ? 1 : undefined),
    getOverlayToken: async () => OVERLAY_TOKEN,
  },
  overlay: {
    findEnabledTriggers: async (_channelId: number, refs: unknown[]) => refs,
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
  const running: RunningApplication[] = [];
  const clients: WsClient[] = [];

  beforeEach(() => {
    vi.doMock('../../apps/server/src/runtime/botSupervisor', () => ({ BotSupervisor: { load: app.loadSupervisor } }));
    vi.stubEnv('PORT', '0');
    app.loadSupervisor.mockResolvedValue(supervisor);
    app.supervisorStart.mockResolvedValue(undefined);
    app.supervisorStop.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    clients.splice(0).forEach((client) => client.terminate());
    await Promise.all(running.splice(0).map((application) => application.stop()));
    vi.doUnmock('../../apps/server/src/runtime/botSupervisor');
    process.exitCode = undefined;
  });

  const startApp = async (mode?: string): Promise<RunningApplication> => {
    if (mode) vi.stubEnv('SERVER_MODE', mode);
    const { startApplication } = await import('../../apps/server/src/index');
    const application = await startApplication(repos);
    running.push(application);
    return application;
  };

  /** Stops an application the test started, so afterEach does not stop it again. */
  const stopApp = async (application: RunningApplication) => {
    running.splice(running.indexOf(application), 1);
    await application.stop();
  };

  const health = async (url: string) => (await fetch(`${url}/health`)).json();

  const connectOverlay = async (url: string) => {
    const client = new WebSocket(`${url.replace('http', 'ws')}/events/${OVERLAY_TOKEN}`);
    clients.push(client);
    const received: unknown[] = [];
    client.on('message', (data) => received.push(JSON.parse(data.toString())));
    const closed = new Promise<number>((resolve) => client.once('close', resolve));
    await new Promise((resolve, reject) => { client.once('open', resolve); client.once('error', reject); });
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Overlay connected.'));
    return { received, closed };
  };

  it('starts nothing when it is imported', async () => {
    await import('../../apps/server/src/index');
    expect(app.initializeChatCommandRuntime).not.toHaveBeenCalled();
    expect(app.loadSupervisor).not.toHaveBeenCalled();
  });

  it('in mode all, starts the command runtime, every ready channel, and the HTTP server', async () => {
    const application = await startApp();
    expect(application.channels).toEqual(['streamer', 'other']);
    expect(application.url).toMatch(/^http:\/\/localhost:\d+$/);
    expect(await health(application.url!)).toEqual({ status: 'ok' });
    expect(app.loadSupervisor).toHaveBeenCalledWith(repos, {
      overlays: expect.objectContaining({ forChannel: expect.any(Function) }),
      tokens: expect.objectContaining({ get: expect.any(Function), load: expect.any(Function) }),
      onStatusChange: expect.any(Function),
      onChannelChange: expect.any(Function),
    });
    expect(app.supervisorStart).toHaveBeenCalledOnce();
    expect(app.initializeChatCommandRuntime.mock.invocationCallOrder[0])
      .toBeLessThan(app.loadSupervisor.mock.invocationCallOrder[0]);
    expect(logger.info).toHaveBeenCalledWith(`Server (all) listening on ${application.url}`);
    expect(process.exitCode).toBeUndefined();
  });

  it('sends the channel events to the overlays connected on the same port', async () => {
    const application = await startApp();
    const overlay = await connectOverlay(application.url!);
    const botEvents = (app.loadSupervisor.mock.calls[0][1] as { overlays: ChannelOverlays }).overlays;
    await botEvents.forChannel(1).commandExecuted({ command: '!hola', source: 'chat', data: {}, response: 'Hola', overlayTriggers: [{ sourceType: 'command', commandId: 7 }] });
    await vi.waitFor(() => expect(overlay.received).toEqual([expect.objectContaining({ key: '!hola' })]));
  });

  it('stops the channels, closes the overlays, and closes the HTTP server', async () => {
    const application = await startApp();
    const overlay = await connectOverlay(application.url!);
    await stopApp(application);
    expect(app.supervisorStop).toHaveBeenCalledOnce();
    await expect(overlay.closed).resolves.toBe(1006);
    await expect(fetch(`${application.url}/health`)).rejects.toThrow();
  });

  it('in mode api, serves HTTP without starting the bot', async () => {
    const application = await startApp('api');
    expect(application.channels).toEqual([]);
    expect(await health(application.url!)).toEqual({ status: 'ok' });
    await connectOverlay(application.url!);
    expect(app.loadSupervisor).not.toHaveBeenCalled();
    await stopApp(application);
    expect(app.supervisorStop).not.toHaveBeenCalled();
  });

  it('in mode bot, starts every ready channel without listening', async () => {
    const application = await startApp('bot');
    expect(application.channels).toEqual(['streamer', 'other']);
    expect(application.url).toBeUndefined();
    expect(app.supervisorStart).toHaveBeenCalledOnce();
    await stopApp(application);
    expect(app.supervisorStop).toHaveBeenCalledOnce();
  });

  it('logs a failing channel startup and keeps serving HTTP', async () => {
    const error = new Error('chat down');
    app.supervisorStart.mockRejectedValue(error);
    const application = await startApp();
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Bot startup failed:', error));
    expect(await health(application.url!)).toEqual({ status: 'ok' });
    expect(process.exitCode).toBe(1);
  });

  it('rejects and starts nothing else when the command runtime fails', async () => {
    app.initializeChatCommandRuntime.mockRejectedValue(new Error('db down'));
    const { startApplication } = await import('../../apps/server/src/index');
    await expect(startApplication(repos)).rejects.toThrow('db down');
    expect(app.loadSupervisor).not.toHaveBeenCalled();
  });

  it('starts without ready channels', async () => {
    app.loadSupervisor.mockResolvedValue({ ...supervisor, channelNames: [] });
    const application = await startApp();
    expect(application.channels).toEqual([]);
    expect(await health(application.url!)).toEqual({ status: 'ok' });
  });

  it('rejects when the bot cannot load its channels, without starting the HTTP server', async () => {
    app.loadSupervisor.mockRejectedValue(new Error('db down'));
    const { startApplication } = await import('../../apps/server/src/index');
    await expect(startApplication(repos)).rejects.toThrow('db down');
    expect(app.supervisorStart).not.toHaveBeenCalled();
    expect(logger.info).not.toHaveBeenCalledWith(expect.stringMatching(/listening/));
  });

  it('rejects and stops the channels when the port is taken', async () => {
    const taken = net.createServer();
    await new Promise<void>((resolve) => { taken.listen(0, '0.0.0.0', resolve); });
    vi.stubEnv('PORT', String((taken.address() as AddressInfo).port));
    try {
      const { startApplication } = await import('../../apps/server/src/index');
      await expect(startApplication(repos)).rejects.toThrow(/EADDRINUSE/);
      expect(app.supervisorStop).toHaveBeenCalledOnce();
    } finally {
      await new Promise((resolve) => { taken.close(resolve); });
    }
  });
});

describe('start', () => {
  const originalArgv = process.argv;
  let signalHandlers: Map<string, () => void>;

  beforeEach(() => {
    vi.doMock('@runge-bot/db', () => ({ openDatabase: app.openDatabase }));
    vi.doMock('@runge-bot/db/migrate', () => ({ migrateDatabase: app.migrateDatabase }));
    vi.doMock('@runge-bot/db/repositories', () => ({ createRepositories: app.createRepositories }));
    vi.doMock('../../apps/server/src/index', () => ({ startApplication: app.startApplication }));
    // The real library would sweep DATA_DIR/overlay-assets, the developer's own files.
    vi.doMock('@runge-bot/db/overlayAssets', () => ({ createOverlayAssetLibrary: () => ({ removeUnused: app.removeUnusedOverlayFiles }) }));
    app.removeUnusedOverlayFiles.mockResolvedValue(0);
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
    vi.doUnmock('@runge-bot/db');
    vi.doUnmock('@runge-bot/db/migrate');
    vi.doUnmock('@runge-bot/db/repositories');
    vi.doUnmock('../../apps/server/src/index');
    vi.doUnmock('@runge-bot/db/overlayAssets');
  });

  const runStart = async (...args: string[]) => {
    process.argv = ['node', 'start.js', ...args];
    await import('../../apps/server/src/start');
  };

  const started = () => vi.waitFor(() => expect(signalHandlers.size).toBe(2));

  it('starts every ready channel, in order', async () => {
    await runStart();
    await started();
    expect(app.migrateDatabase).toHaveBeenCalledWith(db);
    expect(app.createRepositories).toHaveBeenCalledWith(db);
    expect(app.startApplication).toHaveBeenCalledWith(repos);
    expect(app.closeDatabase).not.toHaveBeenCalled();
    expect(app.removeUnusedOverlayFiles.mock.invocationCallOrder[0]).toBeLessThan(app.startApplication.mock.invocationCallOrder[0]!);
    expect(logger.info).toHaveBeenCalledWith('Running channels: streamer');
    const order = [app.openDatabase, app.migrateDatabase, app.initializeChatCommandPermissions, app.startApplication]
      .map((mock) => mock.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((first, second) => first - second));
  });

  it('says how to add a channel when none is ready', async () => {
    app.startApplication.mockResolvedValue({ channels: [], stop: app.stopApplication });
    await runStart();
    await started();
    expect(logger.info).toHaveBeenCalledWith('No channel is ready yet. Add one with yarn channel:add <broadcaster> <bot>: it starts without a restart.');
  });

  it('does not ask for a channel in mode api, which runs no bot', async () => {
    vi.stubEnv('SERVER_MODE', 'api');
    app.startApplication.mockResolvedValue({ channels: [], stop: app.stopApplication });
    await runStart();
    await started();
    expect(logger.info).not.toHaveBeenCalledWith(expect.stringMatching(/^No channel is ready yet/));
  });

  it('rejects arguments before opening the database, pointing to channel:add', async () => {
    await runStart('streamer');
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(console.error).toHaveBeenCalledWith('Application startup failed:', new Error(
      'Usage: yarn start. It starts every channel that is ready; add a channel with yarn channel:add <broadcaster> <bot>, also while it runs.',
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
    ['the application', () => app.startApplication.mockRejectedValue(new Error('listen EADDRINUSE'))],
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
