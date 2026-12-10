import path from 'path';
import { AppConfigError, getAppConfig } from '@runge-bot/config/appConfig';
import { getOverlayPageUrl } from '@runge-bot/config/overlayUrls';
import { getBackupDir, getLogFile } from '@runge-bot/config/paths';
import { openDatabase } from '@runge-bot/db';
import { backupFileName, pruneBackups, writeBackup } from '@runge-bot/db/backup';
import { migrateDatabase } from '@runge-bot/db/migrate';
import { createRepositories } from '@runge-bot/db/repositories';
import { createOverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import logger from '@runge-bot/core/utils/logger';
import type { BackupLabel, OverlayUrl, ServerStartFailure } from '@runge-bot/contracts/serverProcess';
import { startApplication } from './index';
import { attachLogFile } from './logFile';
import type { ServerNotices } from './services/serverNotices';

/** How many daily backups are kept: older ones are deleted after each new one. */
export const DAILY_BACKUPS_KEPT = 7;

export interface RunServerOptions {
  /** Receives what the user should act on (also logged). The desktop app shows it as a notification. */
  onNotice?: ServerNotices;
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
  /** Stops the application, closes the database, and closes the log file. Later calls return the same promise. */
  stop: () => Promise<void>;
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const isPortInUse = (error: unknown): boolean => (
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'EADDRINUSE'
);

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
  try {
    const openDb = await stage(openDatabase, (error) => new ServerStartError('database', `The database could not be opened: ${errorMessage(error)}`, error));
    db = openDb;
    repos = await stage(async () => {
      await migrateDatabase(openDb);
      const created = createRepositories(openDb);
      await created.chatCommands.initializeChatCommandPermissions();
      return created;
    }, (error) => new ServerStartError('database', `The database could not be prepared: ${errorMessage(error)}`, error));
    application = await stage(async () => {
      // Files left by deleted accounts or interrupted uploads: rows go first, so they have no row.
      const unusedFiles = await createOverlayAssetLibrary(repos.overlay).removeUnused();
      if (unusedFiles) logger.info(`Removed ${unusedFiles} overlay file(s) that no channel uses.`);
      return startApplication(repos, { onNotice: options.onNotice });
    }, (error) => (isPortInUse(error)
      ? new ServerStartError('port-in-use', `Port ${config.server.port} is already in use. Close the program that uses it (maybe another RungeBot) and try again.`, error)
      : new ServerStartError('unknown', errorMessage(error), error)));
  } catch (error) {
    await db?.close();
    logger.error(`Server startup failed: ${errorMessage(error)}`);
    await detachLogFile();
    throw error;
  }
  if (application.channels.length) logger.info(`Running channels: ${application.channels.join(', ')}`);

  const running = application;
  const openDb = db;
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
    stop: () => {
      stopping ??= (async () => {
        try {
          await running.stop();
        } finally {
          await openDb.close();
          logger.info('Server stopped.');
          await detachLogFile();
        }
      })();
      return stopping;
    },
  };
};
