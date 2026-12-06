import http from 'http';
import startObsViewsServer from './services/obsViewsServer';
import { BotEventsServer } from './services/botEvents';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import { BotSupervisor } from './runtime/botSupervisor';
import logger from '@twitch-bot/core/utils/logger';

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
  const botEvents = new BotEventsServer(repos.channels);
  const supervisor = await BotSupervisor.load(repos, botEvents);
  supervisor.start().catch((error: unknown) => {
    logger.error('Bot startup failed:', error);
    process.exitCode = 1;
  });
  botEvents.start();
  const obsViewsServer = startObsViewsServer(repos.channels);

  return {
    channels: supervisor.channelNames,
    stop: async () => {
      await supervisor.stop();
      await botEvents.stop();
      await closeServer(obsViewsServer);
    },
  };
};
