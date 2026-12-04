import { initializeChatCommandRuntime } from './db/chatCommands';
import startBot from './bot';
import startObsViewsServer from './services/obsViewsServer';
import { startBotEventsServer } from './services/botEvents';
import { initializeStreamStatus } from './services/twitch/streamStatus';
import { ChannelContext } from './domain/channel';
import logger from './utils/logger';

/** Starts the command runtime, the stream state, the bot, the overlay events server, and the OBS views. start.ts calls it after the logins. */
export const startApplication = async (channel: ChannelContext): Promise<void> => {
  await initializeChatCommandRuntime();
  await initializeStreamStatus(channel);
  startBot(channel).catch((error: unknown) => {
    logger.error('Bot startup failed:', error);
    process.exitCode = 1;
  });
  startBotEventsServer();
  startObsViewsServer();
};
