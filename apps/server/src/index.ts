import 'reflect-metadata';
import type { AddressInfo } from 'net';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplicationContext } from '@nestjs/common';
import { getAppConfig } from '@runge-bot/config/appConfig';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import { AppModule } from './modules/appModule';
import { BotService } from './modules/bot/botService';
import { NestLogger } from './modules/nestLogger';

const HOSTNAME = '0.0.0.0';
/** Largest JSON body: the export of a channel with many commands passes Express's default 100 KB. */
const JSON_BODY_LIMIT = '5mb';
const OVERLAY_FILE_LIMIT = '50mb';

export interface RunningApplication {
  /** Logins of the channels the bot runs (none in `api` mode). */
  channels: string[];
  /** Base URL of the HTTP server, or undefined in `bot` mode, which does not listen. */
  url?: string;
  /** Stops every channel, closes the overlays, and closes the HTTP server. The caller closes the database. */
  stop: () => Promise<void>;
}

/** Starts the HTTP server (API, overlay pages, overlay events) on PORT, after its bootstrap hooks. */
const listen = async (app: NestExpressApplication, port: number): Promise<string> => {
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.useBodyParser('raw', {
    type: ['application/octet-stream', 'image/png', 'image/gif', 'image/jpeg', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/aac', 'audio/mp4', 'audio/webm', 'video/mp4', 'video/webm', 'text/html', 'text/css', 'text/javascript', 'application/javascript'],
    limit: OVERLAY_FILE_LIMIT,
  });
  await app.listen(port, HOSTNAME);
  const address = app.getHttpServer().address() as AddressInfo;
  return `http://localhost:${address.port}`;
};

/**
 * Starts the server in SERVER_MODE (`all` by default): the command runtime, then the Nest app with
 * the bot (every ready channel) and the HTTP server on PORT. start.ts calls it after migrating the
 * database. It starts without ready channels too. Rejects, with everything already stopped, when the
 * port is taken.
 */
export const startApplication = async (repos: Repositories): Promise<RunningApplication> => {
  const { mode, port } = getAppConfig().server;
  await repos.chatCommands.initializeChatCommandRuntime();

  const module = AppModule.forMode(mode, repos);
  const options = { logger: new NestLogger(), abortOnError: false };
  let app: INestApplicationContext;
  let url: string | undefined;
  if (mode === 'bot') {
    app = await NestFactory.createApplicationContext(module, options);
  } else {
    // Overlays keep their connections open: without forcing them closed, close() would wait for them.
    app = await NestFactory.create(module, new ExpressAdapter(), { ...options, forceCloseConnections: true });
  }
  try {
    if (mode === 'bot') await app.init();
    else url = await listen(app as NestExpressApplication, port);
  } catch (error) {
    await app.close();
    throw error;
  }
  if (url) logger.info(`Server (${mode}) listening on ${url}`);

  return {
    channels: mode === 'api' ? [] : app.get(BotService).channelNames,
    url,
    stop: () => app.close(),
  };
};
