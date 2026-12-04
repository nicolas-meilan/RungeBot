import { initializeChatCommandRuntime } from './db/chatCommands';
import startBot from './bot';
import startObsViewsServer from './services/obsViewsServer';
import { startBotEventsServer } from './services/botEvents';
import Stream from './Stream';
import logger from './utils/logger';

/** Starts the command runtime, the stream state, the bot, the overlay events server, and the OBS views. start.ts calls it after the logins. */
export const startApplication = async (): Promise<void> => {
  await initializeChatCommandRuntime();
  await Stream.shared.initialize();
  startBot().catch((error: unknown) => {
    logger.error('Bot startup failed:', error);
    process.exitCode = 1;
  });
  startBotEventsServer();
  startObsViewsServer();
};
