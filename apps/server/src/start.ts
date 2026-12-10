import { getAppConfig } from '@runge-bot/config/appConfig';
import logger from '@runge-bot/core/utils/logger';
import { runServer, ServerStartError } from './runServer';

const USAGE = 'Usage: yarn start. It starts every channel that is ready; add a channel with yarn channel:add <broadcaster> <bot>, also while it runs.';

const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/** The command line entry point (yarn start): runs the server until SIGTERM or SIGINT. */
const start = async (): Promise<void> => {
  if (process.argv.length > 2) throw new Error(USAGE);

  const server = await runServer();
  if (!server.channels.length && getAppConfig().server.mode !== 'api') {
    logger.info('No channel is ready yet. Add one with yarn channel:add <broadcaster> <bot>: it starts without a restart.');
  }

  let stopping: Promise<void> | undefined;
  const shutdown = (signal: string): Promise<void> => {
    stopping ??= (async () => {
      logger.info(`${signal} received. Stopping the bot...`);
      await server.stop();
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
  // runServer already logged why it could not start; a configuration error lists what to fix.
  if (!(error instanceof ServerStartError) || error.reason === 'config') {
    console.error('Application startup failed:', error instanceof ServerStartError ? error.message : error);
  }
  process.exitCode = 1;
});
