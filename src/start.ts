import { normalizeTwitchUsername } from './utils/twitchUsername';
import { AppConfigError, getAppConfig } from './config/appConfig';
import { setBroadcasterUsername } from './config/activeChannel';
import { openDatabase } from './db';
import { initializeDatabase } from './db/schema';
import { createRepositories } from './db/repositories';
import { initializeBroadcastSession, initializeBotSession } from './services/twitch/auth';
import { RunningApplication, startApplication } from './index';
import logger from './utils/logger';

const USAGE = 'Usage: yarn start [twitch-username]. With a username, its broadcaster and bot log in first when needed. Usernames may include an optional leading @.';

const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

const start = async (): Promise<void> => {
  const argument = process.argv[2];
  const username = argument === undefined ? undefined : normalizeTwitchUsername(argument);
  if ((argument !== undefined && !username) || process.argv.length > 3) throw new Error(USAGE);

  // Fails before anything starts when .env is missing a required value or has an invalid one.
  getAppConfig();

  // The connection stays open while the bot runs; it is closed on shutdown or when startup fails.
  const db = await openDatabase();
  let application: RunningApplication;
  try {
    await initializeDatabase(db);
    const repos = createRepositories(db);
    await repos.chatCommands.initializeChatCommandPermissions();
    if (username) {
      // Logs in the channel's broadcaster and bot when their tokens are missing or expired. A9 moves this to yarn channel:add.
      setBroadcasterUsername(username);
      await initializeBroadcastSession(repos);
      await initializeBotSession(repos);
    }
    application = await startApplication(repos);
  } catch (error) {
    await db.close();
    throw error;
  }
  logger.info(`Running channels: ${application.channels.join(', ')}`);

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
