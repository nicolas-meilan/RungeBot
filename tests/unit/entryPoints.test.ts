import fs from 'fs';
import net, { type AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inactiveTelemetry, type ServerTelemetry } from '../../apps/server/src/services/telemetry';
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
  attachLogFile: vi.fn(),
  detachLogFile: vi.fn(),
  waitForFreePort: vi.fn(),
  runServer: vi.fn(),
  stopServer: vi.fn(),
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
    markOverlayUsed: async () => undefined,
    getChannels: async () => [{ id: 1, publicId: 'p1', twitchId: '1001', username: 'streamer', twitchUsername: 'streamer' }],
  },
  music: { pauseAll: async () => undefined },
  giveaways: { getActiveChannels: async () => [] },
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

  const startApp = async (mode?: string, onNotice?: (notice: unknown) => void, telemetry?: ServerTelemetry): Promise<RunningApplication> => {
    if (mode) vi.stubEnv('SERVER_MODE', mode);
    const { startApplication } = await import('../../apps/server/src/index');
    const application = await startApplication(repos, { onNotice, telemetry });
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

  it('passes a channel that failed to start to the notices listener, which cannot break the bot, and its error to telemetry', async () => {
    const onNotice = vi.fn(() => { throw new Error('listener down'); });
    const telemetry: ServerTelemetry = { ...inactiveTelemetry, track: vi.fn(), captureError: vi.fn() };
    await startApp(undefined, onNotice, telemetry);
    const { onChannelFailed } = app.loadSupervisor.mock.calls[0][1] as { onChannelFailed: (channel: { name: string }, error: unknown) => void };
    const failure = new Error('chat down');
    expect(() => onChannelFailed({ name: 'streamer' }, failure)).not.toThrow();
    expect(onNotice).toHaveBeenCalledWith({ kind: 'channel-failed', channel: 'streamer' });
    // Which channel stays out of telemetry: only the error, redacted by the adapter.
    expect(telemetry.captureError).toHaveBeenCalledExactlyOnceWith(failure, { source: 'channel_failed' });
    expect(logger.error).toHaveBeenCalledWith('A server notice listener failed:', expect.any(Error));
  });

  it('in mode all, starts the command runtime, every ready channel, and the HTTP server', async () => {
    const application = await startApp();
    expect(application.channels).toEqual(['streamer', 'other']);
    expect(application.url).toMatch(/^http:\/\/localhost:\d+$/);
    expect(await health(application.url!)).toEqual({ status: 'ok', version: expect.any(String) });
    expect(app.loadSupervisor).toHaveBeenCalledWith(repos, {
      overlays: expect.objectContaining({ forChannel: expect.any(Function) }),
      tokens: expect.objectContaining({ get: expect.any(Function), load: expect.any(Function) }),
      onStatusChange: expect.any(Function),
      onMusicUsage: expect.any(Function),
      onChannelChange: expect.any(Function),
      onChannelFailed: expect.any(Function),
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
    expect(await health(application.url!)).toEqual({ status: 'ok', version: expect.any(String) });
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
    expect(await health(application.url!)).toEqual({ status: 'ok', version: expect.any(String) });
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
    expect(await health(application.url!)).toEqual({ status: 'ok', version: expect.any(String) });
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


/** Mocks what runServer opens and starts; with realApplication, the application is real (its bot stays mocked). */
const mockServerParts = ({ realApplication = false } = {}) => {
  vi.doMock('@runge-bot/db', () => ({ openDatabase: app.openDatabase }));
  vi.doMock('@runge-bot/db/migrate', () => ({ migrateDatabase: app.migrateDatabase }));
  vi.doMock('@runge-bot/db/repositories', () => ({ createRepositories: app.createRepositories }));
  // The real library would sweep DATA_DIR/overlay-assets, the developer's own files.
  vi.doMock('@runge-bot/db/overlayAssets', () => ({ createOverlayAssetLibrary: () => ({ removeUnused: app.removeUnusedOverlayFiles }) }));
  vi.doMock('../../apps/server/src/logFile', () => ({ attachLogFile: app.attachLogFile }));
  if (!realApplication) {
    vi.doMock('../../apps/server/src/index', () => ({ startApplication: app.startApplication }));
    vi.doMock('../../apps/server/src/portCheck', () => ({ waitForFreePort: app.waitForFreePort }));
  }
  app.waitForFreePort.mockResolvedValue(true);
  app.removeUnusedOverlayFiles.mockResolvedValue(0);
  app.openDatabase.mockResolvedValue(db);
  app.createRepositories.mockReturnValue(repos);
  app.attachLogFile.mockReturnValue(app.detachLogFile);
  app.startApplication.mockResolvedValue({ channels: ['streamer'], url: 'http://localhost:7788', stop: app.stopApplication });
};

const unmockServerParts = () => {
  for (const module of ['@runge-bot/db', '@runge-bot/db/migrate', '@runge-bot/db/repositories', '@runge-bot/db/overlayAssets',
    '../../apps/server/src/logFile', '../../apps/server/src/index', '../../apps/server/src/portCheck']) vi.doUnmock(module);
};

const startError = async (start: Promise<unknown>) => {
  const { ServerStartError } = await import('../../apps/server/src/runServer');
  const error = await start.then(() => undefined, (rejection: unknown) => rejection);
  expect(error).toBeInstanceOf(ServerStartError);
  return error as InstanceType<typeof ServerStartError>;
};

describe('runServer', () => {
  beforeEach(() => mockServerParts());
  afterEach(unmockServerParts);

  const loadRunServer = async () => (await import('../../apps/server/src/runServer')).runServer;

  it('opens and migrates the database, then starts the application, in order', async () => {
    const server = await (await loadRunServer())();
    expect(server).toMatchObject({ channels: ['streamer'], url: 'http://localhost:7788' });
    expect(app.migrateDatabase).toHaveBeenCalledWith(db);
    expect(app.createRepositories).toHaveBeenCalledWith(db);
    expect(app.startApplication).toHaveBeenCalledWith(repos, { onNotice: undefined, telemetry: expect.objectContaining({ track: expect.any(Function) }), usage: expect.objectContaining({ count: expect.any(Function) }) });
    expect(app.closeDatabase).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith('Running channels: streamer');
    const order = [app.openDatabase, app.migrateDatabase, app.initializeChatCommandPermissions, app.removeUnusedOverlayFiles, app.startApplication]
      .map((mock) => mock.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((first, second) => first - second));
  });

  it('does not log to a file without LOG_FILE', async () => {
    await (await loadRunServer())();
    expect(app.attachLogFile).not.toHaveBeenCalled();
  });

  it('logs to LOG_FILE, resolved from the data folder, until it stops', async () => {
    const dataDir = path.join(os.tmpdir(), 'rungebot-data');
    vi.stubEnv('DATA_DIR', dataDir);
    vi.stubEnv('LOG_FILE', path.join('logs', 'rungebot.log'));
    const server = await (await loadRunServer())();
    expect(app.attachLogFile).toHaveBeenCalledWith(path.join(dataDir, 'logs', 'rungebot.log'));
    expect(app.attachLogFile.mock.invocationCallOrder[0]).toBeLessThan(app.openDatabase.mock.invocationCallOrder[0]!);
    await server.stop();
    expect(app.detachLogFile).toHaveBeenCalledOnce();
  });

  it('stops once: the application first, then the database and the log file', async () => {
    vi.stubEnv('LOG_FILE', path.join(os.tmpdir(), 'rungebot.log'));
    const server = await (await loadRunServer())();
    const first = server.stop();
    expect(server.stop()).toBe(first);
    await first;
    await server.stop();
    expect(app.stopApplication).toHaveBeenCalledOnce();
    expect(app.closeDatabase).toHaveBeenCalledOnce();
    expect(app.detachLogFile).toHaveBeenCalledOnce();
    expect(logger.info).toHaveBeenCalledWith('Server stopped.');
    expect(vi.mocked(logger.info).mock.invocationCallOrder.at(-1)).toBeLessThan(app.detachLogFile.mock.invocationCallOrder[0]!);
    expect(app.stopApplication.mock.invocationCallOrder[0]).toBeLessThan(app.closeDatabase.mock.invocationCallOrder[0]!);
  });

  it('passes the notices listener to the application', async () => {
    const onNotice = vi.fn();
    await (await loadRunServer())({ onNotice });
    expect(app.startApplication).toHaveBeenCalledWith(repos, { onNotice, telemetry: expect.objectContaining({ track: expect.any(Function) }), usage: expect.objectContaining({ count: expect.any(Function) }) });
  });

  it('lists the overlay URL of every channel', async () => {
    vi.stubEnv('PORT', '6789');
    const server = await (await loadRunServer())();
    expect(await server.overlayUrls()).toEqual([{ channel: 'streamer', url: `http://localhost:6789/overlay/${OVERLAY_TOKEN}` }]);
  });

  it('writes backups in the backup folder and keeps only the latest daily ones', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-backups-'));
    vi.stubEnv('DATA_DIR', dataDir);
    const backupDir = path.join(dataDir, 'backup');
    fs.mkdirSync(backupDir);
    const oldDaily = Array.from({ length: 8 }, (_, day) => `database-202601${String(day + 10)}-030000-daily.db`);
    for (const name of [...oldDaily, 'database-20260101-000000.db', 'database-20260101-000000-pre-migration.db']) {
      fs.writeFileSync(path.join(backupDir, name), '');
    }
    const writeBackup = vi.fn(async (_db: unknown, file: string) => { fs.writeFileSync(file, 'copy'); });
    vi.doMock('@runge-bot/db/backup', async (importOriginal) => ({
      ...await importOriginal<typeof import('@runge-bot/db/backup')>(),
      writeBackup,
    }));
    try {
      const server = await (await loadRunServer())();
      const manual = await server.backup('manual');
      expect(path.basename(manual)).toMatch(/^database-\d{8}-\d{6}\.db$/);
      const daily = await server.backup('daily');
      expect(writeBackup).toHaveBeenLastCalledWith(db, daily);
      const left = fs.readdirSync(backupDir);
      expect(left.filter((name) => name.endsWith('-daily.db')).sort()).toEqual([...oldDaily.slice(2), path.basename(daily)].sort());
      expect(left).toContain('database-20260101-000000.db');
      expect(left).toContain('database-20260101-000000-pre-migration.db');
      expect(left).toContain(path.basename(manual));
    } finally {
      vi.doUnmock('@runge-bot/db/backup');
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('still closes the database when the application does not stop', async () => {
    app.stopApplication.mockRejectedValue(new Error('stuck'));
    const server = await (await loadRunServer())();
    await expect(server.stop()).rejects.toThrow('stuck');
    expect(app.closeDatabase).toHaveBeenCalledOnce();
  });

  it('fails with reason config, and says what to fix, without opening the database', async () => {
    vi.stubEnv('ENCRYPTION_KEY', 'short');
    const error = await startError((await loadRunServer())());
    expect(error.reason).toBe('config');
    expect(error.message).toContain('ENCRYPTION_KEY must have at least 32 characters');
    expect(app.openDatabase).not.toHaveBeenCalled();
  });

  it('fails with reason database when the database does not open', async () => {
    app.openDatabase.mockRejectedValue(new Error('locked'));
    const error = await startError((await loadRunServer())());
    expect(error).toMatchObject({ reason: 'database', message: 'The database could not be opened: locked' });
    expect(logger.error).toHaveBeenCalledWith('Server startup failed: The database could not be opened: locked');
  });

  it.each([
    ['the migration', () => app.migrateDatabase.mockRejectedValue(new Error('bad migration'))],
    ['the permissions', () => app.initializeChatCommandPermissions.mockRejectedValue(new Error('bad migration'))],
  ])('fails with reason database and closes it when %s fails', async (_case, fail) => {
    vi.stubEnv('LOG_FILE', path.join(os.tmpdir(), 'rungebot.log'));
    fail();
    const error = await startError((await loadRunServer())());
    expect(error).toMatchObject({ reason: 'database', message: 'The database could not be prepared: bad migration' });
    expect(app.startApplication).not.toHaveBeenCalled();
    expect(app.closeDatabase).toHaveBeenCalledOnce();
    expect(app.detachLogFile).toHaveBeenCalledOnce();
    expect(vi.mocked(logger.error).mock.invocationCallOrder[0]).toBeLessThan(app.detachLogFile.mock.invocationCallOrder[0]!);
  });

  it('fails with reason port-in-use before it opens the database when the port stays taken', async () => {
    vi.stubEnv('LOG_FILE', path.join(os.tmpdir(), 'rungebot.log'));
    app.waitForFreePort.mockResolvedValue(false);
    const error = await startError((await loadRunServer())());
    expect(error.reason).toBe('port-in-use');
    expect(error.message).toContain('Port 7788 is already in use');
    expect(app.openDatabase).not.toHaveBeenCalled();
    expect(app.startApplication).not.toHaveBeenCalled();
    expect(app.detachLogFile).toHaveBeenCalledOnce();
  });

  it('does not check the port in bot mode, which does not listen', async () => {
    vi.stubEnv('SERVER_MODE', 'bot');
    await (await loadRunServer())();
    expect(app.waitForFreePort).not.toHaveBeenCalled();
  });

  it('fails with reason port-in-use, naming the port, when it is taken after the check', async () => {
    app.startApplication.mockRejectedValue(Object.assign(new Error('listen EADDRINUSE: address already in use'), { code: 'EADDRINUSE' }));
    const error = await startError((await loadRunServer())());
    expect(error.reason).toBe('port-in-use');
    expect(error.message).toBe('Port 7788 is already in use. Close the program that uses it (maybe another RungeBot) and try again.');
    expect(app.closeDatabase).toHaveBeenCalledOnce();
  });

  it('fails with reason unknown for anything else, and closes the database', async () => {
    app.startApplication.mockRejectedValue(new Error('boom'));
    const error = await startError((await loadRunServer())());
    expect(error).toMatchObject({ reason: 'unknown', message: 'boom' });
    expect(app.closeDatabase).toHaveBeenCalledOnce();
  });

  describe('with telemetry configured', () => {
    const adapter = { track: vi.fn(), captureError: vi.fn(), shutdown: vi.fn(async () => undefined) };
    const createTelemetryAdapter = vi.fn(() => adapter);
    const telemetryRepo = {
      getInstallationId: vi.fn(async () => 'install-1'),
      hasAcceptedTerms: vi.fn(async () => true),
      getAccountNames: vi.fn(async () => ['streamer']),
      getChannelUsage: vi.fn(async () => []),
      addUsageCounters: vi.fn(async () => undefined),
      getUsageCounters: vi.fn(async () => []),
      // A heartbeat was just sent: none is due.
      getLastHeartbeatAt: vi.fn(async () => Date.now()),
      completeHeartbeat: vi.fn(async () => undefined),
    };
    let crashListeners: number;

    beforeEach(() => {
      vi.stubEnv('TELEMETRY_KEY', 'phc_test');
      for (const mock of [...Object.values(adapter), createTelemetryAdapter]) mock.mockClear();
      telemetryRepo.hasAcceptedTerms.mockResolvedValue(true);
      app.createRepositories.mockReturnValue({ ...repos, telemetry: telemetryRepo });
      crashListeners = process.listenerCount('uncaughtException');
    });

    it('sends once an account accepted, tells it in the log, and flushes before closing the database', async () => {
      const server = await (await loadRunServer())({ createTelemetryAdapter });
      expect(createTelemetryAdapter).toHaveBeenCalledWith(expect.objectContaining({ key: 'phc_test', installationId: 'install-1' }));
      expect(server.telemetry()).toEqual({ installationId: 'install-1', active: true });
      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('Set TELEMETRY=off to turn them off.'));
      expect(process.listenerCount('uncaughtException')).toBe(crashListeners + 1);
      expect(adapter.track).toHaveBeenCalledWith('app_started', { channels: expect.any(Number) });

      await server.stop();
      expect(adapter.shutdown).toHaveBeenCalledOnce();
      expect(adapter.shutdown.mock.invocationCallOrder[0]).toBeLessThan(app.closeDatabase.mock.invocationCallOrder[0]!);
      expect(process.listenerCount('uncaughtException')).toBe(crashListeners);
    });

    it('sends nothing while no account accepted, but reports the installation ID', async () => {
      telemetryRepo.hasAcceptedTerms.mockResolvedValue(false);
      const server = await (await loadRunServer())({ createTelemetryAdapter });
      expect(createTelemetryAdapter).not.toHaveBeenCalled();
      expect(server.telemetry()).toEqual({ installationId: 'install-1', active: false });
      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('once an account accepts the terms'));
      await server.stop();
    });

    it('sends a failed startup with its cause and reason before closing the database', async () => {
      const cause = new Error('bad migration');
      app.migrateDatabase.mockRejectedValue(cause);
      const error = await startError((await loadRunServer())({ createTelemetryAdapter }));
      expect(error.reason).toBe('database');
      expect(adapter.captureError).toHaveBeenCalledExactlyOnceWith(cause, { source: 'server_start', reason: 'database' });
      expect(adapter.shutdown.mock.invocationCallOrder[0]).toBeLessThan(app.closeDatabase.mock.invocationCallOrder[0]!);
      expect(process.listenerCount('uncaughtException')).toBe(crashListeners);
    });

    it('does not send a taken port as an error', async () => {
      app.startApplication.mockRejectedValue(Object.assign(new Error('listen EADDRINUSE'), { code: 'EADDRINUSE' }));
      await startError((await loadRunServer())({ createTelemetryAdapter }));
      expect(adapter.captureError).not.toHaveBeenCalled();
    });

    it('sends nothing about a failed startup when no account accepted', async () => {
      telemetryRepo.hasAcceptedTerms.mockResolvedValue(false);
      app.startApplication.mockRejectedValue(new Error('boom'));
      await startError((await loadRunServer())({ createTelemetryAdapter }));
      expect(createTelemetryAdapter).not.toHaveBeenCalled();
    });
  });
});

describe('runServer with the real application', () => {
  beforeEach(() => {
    mockServerParts({ realApplication: true });
    vi.doMock('../../apps/server/src/runtime/botSupervisor', () => ({ BotSupervisor: { load: app.loadSupervisor } }));
    app.loadSupervisor.mockResolvedValue({ channelNames: [], start: app.supervisorStart, stop: app.supervisorStop });
    app.supervisorStart.mockResolvedValue(undefined);
    app.supervisorStop.mockResolvedValue(undefined);
  });

  afterEach(() => {
    unmockServerParts();
    vi.doUnmock('../../apps/server/src/runtime/botSupervisor');
  });

  it('serves /health until it stops', async () => {
    vi.stubEnv('PORT', '0');
    const { runServer } = await import('../../apps/server/src/runServer');
    const server = await runServer();
    expect(await (await fetch(`${server.url}/health`)).json()).toEqual({ status: 'ok', version: expect.any(String) });
    await server.stop();
    await expect(fetch(`${server.url}/health`)).rejects.toThrow();
    expect(app.closeDatabase).toHaveBeenCalledOnce();
  });

  it('fails with reason port-in-use when another process listens on PORT', async () => {
    const taken = net.createServer();
    await new Promise<void>((resolve) => { taken.listen(0, '0.0.0.0', resolve); });
    const { port } = taken.address() as AddressInfo;
    vi.stubEnv('PORT', String(port));
    try {
      const { runServer } = await import('../../apps/server/src/runServer');
      const error = await startError(runServer());
      expect(error.reason).toBe('port-in-use');
      expect(error.message).toContain(`Port ${port} is already in use`);
      expect(app.openDatabase).not.toHaveBeenCalled();
      expect(app.loadSupervisor).not.toHaveBeenCalled();
    } finally {
      await new Promise((resolve) => { taken.close(resolve); });
    }
  });
});

describe('start', () => {
  const originalArgv = process.argv;
  let signalHandlers: Map<string, () => void>;

  beforeEach(() => {
    vi.doMock('../../apps/server/src/runServer', async (importOriginal) => ({
      ...await importOriginal<typeof import('../../apps/server/src/runServer')>(),
      runServer: app.runServer,
    }));
    app.runServer.mockResolvedValue({ channels: ['streamer'], stop: app.stopServer });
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
    vi.doUnmock('../../apps/server/src/runServer');
  });

  const runStart = async (...args: string[]) => {
    process.argv = ['node', 'start.js', ...args];
    await import('../../apps/server/src/start');
  };

  const started = () => vi.waitFor(() => expect(signalHandlers.size).toBe(2));

  const serverStartError = async (reason: string, message: string) => {
    const { ServerStartError } = await import('../../apps/server/src/runServer');
    return new ServerStartError(reason as never, message);
  };

  it('runs the server and waits for a signal', async () => {
    await runStart();
    await started();
    expect(app.runServer).toHaveBeenCalledOnce();
    expect(logger.info).not.toHaveBeenCalledWith(expect.stringMatching(/^No channel is ready yet/));
  });

  it('says how to add a channel when none is ready', async () => {
    app.runServer.mockResolvedValue({ channels: [], stop: app.stopServer });
    await runStart();
    await started();
    expect(logger.info).toHaveBeenCalledWith('No channel is ready yet. Add one with yarn channel:add <broadcaster> <bot>: it starts without a restart.');
  });

  it('does not ask for a channel in mode api, which runs no bot', async () => {
    vi.stubEnv('SERVER_MODE', 'api');
    app.runServer.mockResolvedValue({ channels: [], stop: app.stopServer });
    await runStart();
    await started();
    expect(logger.info).not.toHaveBeenCalledWith(expect.stringMatching(/^No channel is ready yet/));
  });

  it('rejects arguments before starting anything, pointing to channel:add', async () => {
    await runStart('streamer');
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(console.error).toHaveBeenCalledWith('Application startup failed:', 'Usage: yarn start. It starts every channel that is ready; add a channel with yarn channel:add <broadcaster> <bot>, also while it runs.');
    expect(app.runServer).not.toHaveBeenCalled();
  });

  it('prints what to fix in the configuration', async () => {
    app.runServer.mockRejectedValue(await serverStartError('config', 'Invalid configuration. Check your .env file:\n  - ENCRYPTION_KEY is required'));
    await runStart();
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(console.error).toHaveBeenCalledWith('Application startup failed:', expect.stringContaining('ENCRYPTION_KEY is required'));
    expect(signalHandlers.size).toBe(0);
  });

  it('does not repeat a startup failure that runServer already logged', async () => {
    app.runServer.mockRejectedValue(await serverStartError('port-in-use', 'Port 7788 is already in use.'));
    await runStart();
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
    expect(console.error).not.toHaveBeenCalled();
    expect(signalHandlers.size).toBe(0);
  });

  it('stops the server once on SIGTERM or SIGINT', async () => {
    await runStart();
    await started();
    signalHandlers.get('SIGTERM')!();
    signalHandlers.get('SIGINT')!();
    await vi.waitFor(() => expect(app.stopServer).toHaveBeenCalledOnce());
    expect(logger.info).toHaveBeenCalledWith('SIGTERM received. Stopping the bot...');
    expect(logger.info).toHaveBeenCalledTimes(1);
  });

  it('reports a failed shutdown', async () => {
    const error = new Error('stuck');
    app.stopServer.mockRejectedValue(error);
    await runStart();
    await started();
    signalHandlers.get('SIGINT')!();
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Shutdown failed:', error));
    expect(process.exitCode).toBe(1);
  });
});

describe('embedded server', () => {
  const TELEMETRY = { installationId: 'install-1', active: true };
  const telemetryStatus = () => TELEMETRY;

  const fakeParent = () => {
    const sent: unknown[] = [];
    let listener: ((message: unknown) => void) | undefined;
    return {
      sent,
      receive: (message: unknown) => listener?.(message),
      channel: {
        send: vi.fn(async (message: unknown) => { sent.push(message); }),
        onMessage: (onMessage: (message: unknown) => void) => { listener = onMessage; },
      },
    };
  };

  beforeEach(() => {
    vi.doMock('../../apps/server/src/runServer', async (importOriginal) => ({
      ...await importOriginal<typeof import('../../apps/server/src/runServer')>(),
      runServer: app.runServer,
    }));
    app.runServer.mockResolvedValue({ channels: ['streamer'], url: 'http://localhost:7788', stop: app.stopServer, telemetry: telemetryStatus });
    app.stopServer.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.doUnmock('../../apps/server/src/runServer');
  });

  const loadEmbedded = () => import('../../apps/server/src/embeddedServer');

  it('tells the parent it is ready, and stops, says so, and exits on shutdown', async () => {
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    const exit = vi.fn();
    await runEmbeddedServer(parent.channel, exit);
    expect(parent.sent).toEqual([{ type: 'ready', url: 'http://localhost:7788', channels: ['streamer'], telemetry: TELEMETRY }]);
    parent.receive({ type: 'other' });
    expect(app.stopServer).not.toHaveBeenCalled();
    parent.receive({ type: 'shutdown' });
    parent.receive({ type: 'shutdown' });
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(app.stopServer).toHaveBeenCalledOnce();
    expect(parent.sent).toEqual([expect.objectContaining({ type: 'ready' }), { type: 'stopped' }]);
  });

  it('stops right after starting when the shutdown came during the startup', async () => {
    let finishStart!: (value: unknown) => void;
    app.runServer.mockReturnValue(new Promise((resolve) => { finishStart = resolve; }));
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    const exit = vi.fn();
    const running = runEmbeddedServer(parent.channel, exit);
    parent.receive({ type: 'shutdown' });
    finishStart({ channels: [], stop: app.stopServer, telemetry: telemetryStatus });
    await running;
    expect(app.stopServer).toHaveBeenCalledOnce();
    expect(exit).toHaveBeenCalledWith(0);
    expect(parent.sent).toEqual([{ type: 'ready', channels: [], telemetry: TELEMETRY }, { type: 'stopped' }]);
  });

  it('exits with 1 after a failed shutdown, still saying it stopped', async () => {
    app.stopServer.mockRejectedValue(new Error('stuck'));
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    const exit = vi.fn();
    await runEmbeddedServer(parent.channel, exit);
    parent.receive({ type: 'shutdown' });
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(parent.sent).toContainEqual({ type: 'stopped' });
  });

  it('tells the parent why it could not start, and exits with 1', async () => {
    const { ServerStartError } = await import('../../apps/server/src/runServer');
    app.runServer.mockRejectedValue(new ServerStartError('port-in-use', 'Port 7788 is already in use.'));
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    const exit = vi.fn();
    await runEmbeddedServer(parent.channel, exit);
    expect(parent.sent).toEqual([{ type: 'failed', reason: 'port-in-use', message: 'Port 7788 is already in use.' }]);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('reports an unexpected startup error as unknown', async () => {
    const error = new Error('boom');
    app.runServer.mockRejectedValue(error);
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    const exit = vi.fn();
    await runEmbeddedServer(parent.channel, exit);
    expect(parent.sent).toEqual([{ type: 'failed', reason: 'unknown', message: 'boom' }]);
    expect(logger.error).toHaveBeenCalledWith('Server startup failed:', error);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('never reads .env: the parent builds the environment', async () => {
    const dotenv = await import('dotenv');
    vi.mocked(dotenv.default.config).mockClear();
    app.runServer.mockImplementation(async () => {
      const { getAppConfig } = await import('@runge-bot/config/appConfig');
      getAppConfig();
      return { channels: [], url: 'http://localhost:7788', stop: app.stopServer, telemetry: telemetryStatus };
    });
    const { runEmbeddedServer } = await loadEmbedded();
    await runEmbeddedServer(fakeParent().channel, vi.fn());
    expect(dotenv.default.config).not.toHaveBeenCalled();
  });

  it('sends only messages that match the contract', async () => {
    const { serverProcessMessageSchema } = await import('@runge-bot/contracts/serverProcess');
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    const exit = vi.fn();
    await runEmbeddedServer(parent.channel, exit);
    parent.receive({ type: 'shutdown' });
    await vi.waitFor(() => expect(exit).toHaveBeenCalled());
    for (const message of parent.sent) expect(serverProcessMessageSchema.parse(message)).toEqual(message);
  });

  it('answers backup and overlay URL requests with the same id', async () => {
    const backup = vi.fn(async () => '/data/backup/database-20261210-120000-daily.db');
    const overlayUrls = vi.fn(async () => [{ channel: 'streamer', url: 'http://localhost:7788/overlay/x' }]);
    app.runServer.mockResolvedValue({ channels: [], url: 'http://localhost:7788', stop: app.stopServer, telemetry: telemetryStatus, backup, overlayUrls });
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    await runEmbeddedServer(parent.channel, vi.fn());
    parent.receive({ type: 'backup', id: 1, label: 'daily' });
    parent.receive({ type: 'overlay-urls', id: 2 });
    await vi.waitFor(() => expect(parent.sent).toHaveLength(3));
    expect(backup).toHaveBeenCalledWith('daily');
    expect(parent.sent).toContainEqual({ type: 'backup-done', id: 1, file: '/data/backup/database-20261210-120000-daily.db' });
    expect(parent.sent).toContainEqual({ type: 'overlay-urls', id: 2, urls: [{ channel: 'streamer', url: 'http://localhost:7788/overlay/x' }] });
  });

  it('answers a failed request, and any request after the shutdown, with request-failed', async () => {
    const backup = vi.fn(async () => { throw new Error('disk full'); });
    app.runServer.mockResolvedValue({ channels: [], stop: app.stopServer, telemetry: telemetryStatus, backup, overlayUrls: vi.fn() });
    app.stopServer.mockReturnValue(new Promise(() => undefined));
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    await runEmbeddedServer(parent.channel, vi.fn());
    parent.receive({ type: 'backup', id: 7, label: 'manual' });
    await vi.waitFor(() => expect(parent.sent).toContainEqual({ type: 'request-failed', id: 7, message: 'disk full' }));
    parent.receive({ type: 'shutdown' });
    parent.receive({ type: 'overlay-urls', id: 8 });
    await vi.waitFor(() => expect(parent.sent).toContainEqual({ type: 'request-failed', id: 8, message: 'The server is not running.' }));
  });

  it('passes the notices of the server to the parent', async () => {
    app.runServer.mockImplementation(async ({ onNotice }: { onNotice: (notice: unknown) => void }) => {
      onNotice({ kind: 'login-expired', account: 'botty' });
      return { channels: [], stop: app.stopServer, telemetry: telemetryStatus };
    });
    const { runEmbeddedServer } = await loadEmbedded();
    const parent = fakeParent();
    await runEmbeddedServer(parent.channel, vi.fn());
    expect(parent.sent).toContainEqual({ type: 'notice', notice: { kind: 'login-expired', account: 'botty' } });
  });

  describe('connectToParent', () => {
    it('uses the message port of a utility process', async () => {
      const { connectToParent } = await loadEmbedded();
      let portListener: ((event: { data: unknown }) => void) | undefined;
      const port = { postMessage: vi.fn(), on: vi.fn((_event: string, listener: typeof portListener) => { portListener = listener; }) };
      const parent = connectToParent({ parentPort: port } as unknown as typeof process)!;
      await parent.send({ type: 'stopped' });
      expect(port.postMessage).toHaveBeenCalledWith({ type: 'stopped' });
      const received = vi.fn();
      parent.onMessage(received);
      portListener!({ data: { type: 'shutdown' } });
      expect(received).toHaveBeenCalledWith({ type: 'shutdown' });
    });

    it('uses the IPC channel of a Node fork', async () => {
      const { connectToParent } = await loadEmbedded();
      const proc = {
        connected: true,
        send: vi.fn((_message: unknown, _handle: unknown, _options: unknown, callback: (error: Error | null) => void) => { callback(null); return true; }),
        on: vi.fn(),
      };
      const parent = connectToParent(proc as unknown as typeof process)!;
      await parent.send({ type: 'stopped' });
      expect(proc.send).toHaveBeenCalledWith({ type: 'stopped' }, undefined, undefined, expect.any(Function));
      const received = vi.fn();
      parent.onMessage(received);
      expect(proc.on).toHaveBeenCalledWith('message', received);
    });

    it('finds no parent in a process started from a terminal', async () => {
      const { connectToParent } = await loadEmbedded();
      expect(connectToParent({ connected: false } as unknown as typeof process)).toBeUndefined();
      expect(connectToParent({} as unknown as typeof process)).toBeUndefined();
    });
  });
});
