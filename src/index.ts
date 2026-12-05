import http from 'http';
import startObsViewsServer from './services/obsViewsServer';
import { startBotEventsServer, stopBotEventsServer } from './services/botEvents';
import type { Repositories } from './db/repositories';
import { BotSupervisor } from './runtime/botSupervisor';
import logger from './utils/logger';

export interface RunningApplication {
  /** Logins of the channels the bot runs. */
  channels: string[];
  /** Stops every channel and closes the overlay servers. The caller closes the database. */
  stop: () => Promise<void>;
}

const closeServer = (server: http.Server | undefined): Promise<void> => new Promise((resolve) => {
  if (!server?.listening) {
    resolve();
    return;
  }
  server.close(() => resolve());
});

/**
 * Starts the command runtime, every ready channel, the overlay events server, and the OBS views.
 * start.ts calls it after the logins. Rejects when no channel is ready.
 */
export const startApplication = async (repos: Repositories): Promise<RunningApplication> => {
  await repos.chatCommands.initializeChatCommandRuntime();
  const supervisor = await BotSupervisor.load(repos);
  supervisor.start().catch((error: unknown) => {
    logger.error('Bot startup failed:', error);
    process.exitCode = 1;
  });
  startBotEventsServer();
  const obsViewsServer = startObsViewsServer();

  return {
    channels: supervisor.channelNames,
    stop: async () => {
      await supervisor.stop();
      await stopBotEventsServer();
      await closeServer(obsViewsServer);
    },
  };
};
