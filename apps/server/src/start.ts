import { AppConfigError, getAppConfig } from '@twitch-bot/config/appConfig';
import { openDatabase } from '@twitch-bot/db';
import { migrateDatabase } from '@twitch-bot/db/migrate';
import { createRepositories } from '@twitch-bot/db/repositories';
import { RunningApplication, startApplication } from './index';
import logger from '@twitch-bot/core/utils/logger';

const USAGE = 'Usage: yarn start. It starts every channel that is ready; add a channel with yarn channel:add <broadcaster> <bot>, also while it runs.';

const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

const start = async (): Promise<void> => {
  if (process.argv.length > 2) throw new Error(USAGE);

  // Fails before anything starts when .env is missing a required value or has an invalid one.
  const { mode } = getAppConfig().server;

  // The connection stays open while the bot runs; it is closed on shutdown or when startup fails.
  const db = await openDatabase();
  let application: RunningApplication;
  try {
    await migrateDatabase(db);
    const repos = createRepositories(db);
    await repos.chatCommands.initializeChatCommandPermissions();
    application = await startApplication(repos);
  } catch (error) {
    await db.close();
    throw error;
  }
  if (application.channels.length) logger.info(`Running channels: ${application.channels.join(', ')}`);
  else if (mode !== 'api') logger.info('No channel is ready yet. Add one with yarn channel:add <broadcaster> <bot>: it starts without a restart.');

  let stopping: Promise<void> | undefined;
  const shutdown = (signal: string): Promise<void> => {
    stopping ??= (async () => {
      logger.info(`${signal} received. Stopping the bot...`);
      try {
        await application.stop();
      } finally {
        await db.close();
      }
      logger.info('Bot stopped.');
    })();
    return stopping;
  };
  // Once per signal: repeating it while stopping ends the process the default way.
  for (const signal of SHUTDOWN_SIGNALS) {
    process.once(signal, () => {
      shutdown(signal).catch((error: unknown) => {
        logger.error('Shutdown failed:', error);
        process.exitCode = 1;
      });
    });
  }
};

start().catch((error: unknown) => {
  // A configuration error already lists what to fix; its stack trace adds nothing.
  console.error('Application startup failed:', error instanceof AppConfigError ? error.message : error);
  process.exitCode = 1;
});
