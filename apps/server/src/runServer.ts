import os from 'os';
import path from 'path';
import { AppConfigError, getAppConfig, type AppConfig } from '@runge-bot/config/appConfig';
import { getAppVersion } from '@runge-bot/config/appVersion';
import { getOverlayPageUrl } from '@runge-bot/config/overlayUrls';
import { getBackupDir, getLogFile } from '@runge-bot/config/paths';
import { openDatabase } from '@runge-bot/db';
import { backupFileName, pruneBackups, writeBackup } from '@runge-bot/db/backup';
import { migrateDatabase } from '@runge-bot/db/migrate';
import { createRepositories } from '@runge-bot/db/repositories';
import { createOverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import type { TelemetryProperties } from '@runge-bot/core/domain/telemetry';
import logger from '@runge-bot/core/utils/logger';
import { hideFromLogs } from '@runge-bot/core/utils/logSecrets';
import type { BackupLabel, OverlayUrl, ServerStartFailure, TelemetryStatus } from '@runge-bot/contracts/serverProcess';
import { startApplication } from './index';
import { attachLogFile } from './logFile';
import { waitForFreePort } from './portCheck';
import { installCrashReporting } from './services/crashReporting';
import { createPostHogTelemetry } from './services/posthogTelemetry';
import type { ServerNotices } from './services/serverNotices';
import {
  createServerTelemetry,
  inactiveTelemetry,
  isTelemetryConfigured,
  type ServerTelemetry,
  type TelemetryAdapterFactory,
} from './services/telemetry';
import { createUsageStats, inactiveUsageStats, type UsageStats } from './services/usageStats';

/** How many daily backups are kept: older ones are deleted after each new one. */
export const DAILY_BACKUPS_KEPT = 7;
/** How often the consent (and the account names to redact) is read again. */
const TELEMETRY_REFRESH_MS = 60 * 60 * 1000;
/** How long stopping waits for the last events to be sent. */
const TELEMETRY_FLUSH_TIMEOUT_MS = 2_000;

export interface RunServerOptions {
  /** Receives what the user should act on (also logged). The desktop app shows it as a notification. */
  onNotice?: ServerNotices;
  /** For tests: builds the telemetry adapter instead of PostHog's. */
  createTelemetryAdapter?: TelemetryAdapterFactory;
}

/** Thrown by runServer when it cannot start, after closing what it opened. The message is meant for the user. */
export class ServerStartError extends Error {
  constructor(readonly reason: ServerStartFailure, message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'ServerStartError';
  }
}

export interface RunningServer {
  /** Logins of the channels the bot runs (none in `api` mode). */
  channels: string[];
  /** Base URL of the HTTP server, or undefined in `bot` mode, which does not listen. */
  url?: string;
  /** Writes a backup of the database in the backup folder and returns its path. Daily ones are pruned to the latest few. */
  backup: (label: BackupLabel) => Promise<string>;
  /** The overlay page of every channel, by its broadcaster's Twitch login. */
  overlayUrls: () => Promise<OverlayUrl[]>;
  /** Whether telemetry sends, and the installation's ID when it is configured (the desktop app sends its own errors with it). */
  telemetry: () => TelemetryStatus;
  /** Stops the application, closes the database, and closes the log file. Later calls return the same promise. */
  stop: () => Promise<void>;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What every event and error of this process carries. Never an identity: the version, how it runs, and the system. */
const telemetryProperties = (config: AppConfig): TelemetryProperties => ({
  version: getAppVersion(),
  mode: config.distribution === 'desktop' ? 'desktop' : 'server',
  server_mode: config.server.mode,
  os: process.platform,
  os_version: os.release(),
  arch: process.arch,
  node: process.versions.node,
});

const portInUseError = (port: number, cause?: unknown) => (
  new ServerStartError('port-in-use', `Port ${port} is already in use. Close the program that uses it (maybe another RungeBot) and try again.`, cause)
);

const isPortInUse = (error: unknown): boolean => (
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'EADDRINUSE'
);

/** Tells whoever deploys a server that it sends anonymous statistics, and how to turn them off. */
const logTelemetry = (config: AppConfig, active: boolean): void => {
  if (!isTelemetryConfigured(config.telemetry)) return;
  logger.info(active
    ? 'Anonymous usage statistics and errors are sent to improve RungeBot (see the privacy policy). Set TELEMETRY=off to turn them off.'
    : 'Anonymous usage statistics and errors will be sent once an account accepts the terms. Set TELEMETRY=off to turn them off.');
};

/**
 * Starts the whole server: reads the deploy configuration, opens and migrates the database, and starts the
 * application in SERVER_MODE. Every way of running RungeBot calls it (start.ts from the command line, the
 * embedded entry point from the desktop app). Rejects with a ServerStartError, everything closed, when it
 * cannot start.
 */
export const runServer = async (options: RunServerOptions = {}): Promise<RunningServer> => {
  let config;
  try {
    // Fails before anything starts when the environment is missing a required value or has an invalid one.
    config = getAppConfig();
  } catch (error) {
    if (error instanceof AppConfigError) throw new ServerStartError('config', error.message, error);
    throw error;
  }
  hideFromLogs(config.encryptionKey, config.twitch.clientSecret);
  const logFile = getLogFile();
  const detachLogFile = logFile ? attachLogFile(logFile) : async () => undefined;

  /** Runs one startup stage, turning its error into a ServerStartError of that reason. */
  const stage = async <T>(work: () => Promise<T>, failure: (error: unknown) => ServerStartError): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      throw failure(error);
    }
  };

  let db: Awaited<ReturnType<typeof openDatabase>> | undefined;
  let repos: ReturnType<typeof createRepositories>;
  let application;
  let telemetry: ServerTelemetry = inactiveTelemetry;
  let usage: UsageStats = inactiveUsageStats;
  let removeCrashReporting: () => void = () => undefined;
  try {
    // Before the database and the accounts' tokens are touched: the other RungeBot may be using them.
    const { mode, port, host } = config.server;
    if (mode !== 'bot' && port !== 0 && !await waitForFreePort(port, host)) throw portInUseError(port);
    const openDb = await stage(openDatabase, (error) => new ServerStartError('database', `The database could not be opened: ${errorMessage(error)}`, error));
    db = openDb;
    const created = createRepositories(openDb);
    const baseProperties = telemetryProperties(config);
    telemetry = createServerTelemetry(config.telemetry, created, options.createTelemetryAdapter
      ?? ((settings) => createPostHogTelemetry(settings, { baseProperties })));
    // Always: without it Node prints the whole error of a crash, with the request (and the tokens) inside.
    removeCrashReporting = installCrashReporting(telemetry);
    if (isTelemetryConfigured(config.telemetry)) {
      usage = createUsageStats({ telemetry, repos: created });
    }
    repos = await stage(async () => {
      await migrateDatabase(openDb);
      await created.chatCommands.initializeChatCommandPermissions();
      return created;
    }, (error) => new ServerStartError('database', `The database could not be prepared: ${errorMessage(error)}`, error));
    logTelemetry(config, await telemetry.refreshConsent());
    application = await stage(async () => {
      // Files left by deleted accounts or interrupted uploads: rows go first, so they have no row.
      const unusedFiles = await createOverlayAssetLibrary(repos.overlay).removeUnused();
      if (unusedFiles) logger.info(`Removed ${unusedFiles} overlay file(s) that no channel uses.`);
      return startApplication(repos, { onNotice: options.onNotice, telemetry, usage });
    }, (error) => (isPortInUse(error)
      ? portInUseError(config.server.port, error)
      : new ServerStartError('unknown', errorMessage(error), error)));
  } catch (error) {
    logger.error(`Server startup failed: ${errorMessage(error)}`);
    const reason = error instanceof ServerStartError ? error.reason : 'unknown';
    // A taken port is not a fault of the app. A failed migration may leave consent unreadable: then nothing is sent.
    if (reason !== 'port-in-use' && await telemetry.refreshConsent()) {
      telemetry.captureError(error instanceof ServerStartError && error.cause !== undefined ? error.cause : error, { source: 'server_start', reason });
    }
    await telemetry.shutdown(TELEMETRY_FLUSH_TIMEOUT_MS);
    removeCrashReporting();
    await db?.close();
    await detachLogFile();
    throw error;
  }
  if (application.channels.length) logger.info(`Running channels: ${application.channels.join(', ')}`);
  telemetry.track('app_started', {
    ...(config.telemetry.distribution ? { distribution: config.telemetry.distribution } : {}),
    channels: application.channels.length,
  });
  usage.start();

  const running = application;
  const openDb = db;
  const activeTelemetry = telemetry;
  const activeUsage = usage;
  const refreshTelemetry = setInterval(() => { void activeTelemetry.refreshConsent(); }, TELEMETRY_REFRESH_MS);
  refreshTelemetry.unref();
  let stopping: Promise<void> | undefined;
  return {
    channels: running.channels,
    url: running.url,
    backup: async (label) => {
      const file = path.join(getBackupDir(), backupFileName(new Date(), label === 'daily' ? 'daily' : undefined));
      await writeBackup(openDb, file);
      logger.info(`Database backed up to ${file}.`);
      if (label === 'daily') {
        for (const deleted of pruneBackups(getBackupDir(), 'daily', DAILY_BACKUPS_KEPT)) logger.info(`Deleted the old backup ${deleted}.`);
      }
      return file;
    },
    overlayUrls: async () => {
      const urls: OverlayUrl[] = [];
      for (const channel of await repos.channels.getChannels()) {
        const token = await repos.channels.getOverlayToken(channel.id);
        if (token) urls.push({ channel: channel.twitchUsername, url: getOverlayPageUrl(token) });
      }
      return urls;
    },
    telemetry: () => ({ installationId: activeTelemetry.installationId(), active: activeTelemetry.isActive() }),
    stop: () => {
      stopping ??= (async () => {
        clearInterval(refreshTelemetry);
        try {
          await running.stop();
        } finally {
          await activeUsage.stop();
          await activeTelemetry.shutdown(TELEMETRY_FLUSH_TIMEOUT_MS);
          removeCrashReporting();
          await openDb.close();
          logger.info('Server stopped.');
          await detachLogFile();
        }
      })();
      return stopping;
    },
  };
};
