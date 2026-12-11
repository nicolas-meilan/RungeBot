import {
  serverControlMessageSchema,
  type ServerControlMessage,
  type ServerProcessMessage,
} from '@runge-bot/contracts/serverProcess';
import { skipEnvFile } from '@runge-bot/config/appConfig';
import logger from '@runge-bot/core/utils/logger';
import { runServer, ServerStartError, type RunningServer } from './runServer';

/** The link with the process that started this one. The server does not know what that process is. */
export interface ParentChannel {
  /** Resolves once the message is handed over, so the process can exit after it. */
  send: (message: ServerProcessMessage) => Promise<void>;
  onMessage: (listener: (message: unknown) => void) => void;
}

/** The port a utility process gets from its parent (Electron's process.parentPort), as far as this file uses it. */
interface MessagePortLike {
  on: (event: 'message', listener: (event: { data: unknown }) => void) => void;
  postMessage: (message: unknown) => void;
}

/**
 * The channel with the parent: the message port of a utility process, or the IPC channel of a Node fork.
 * Undefined when the process was not started by another one.
 */
export const connectToParent = (proc: typeof process = process): ParentChannel | undefined => {
  const port = (proc as typeof process & { parentPort?: MessagePortLike }).parentPort;
  if (port) {
    return {
      send: async (message) => {
        port.postMessage(message);
        // postMessage only queues the message: give it a turn of the event loop before an exit.
        await new Promise((resolve) => { setImmediate(resolve); });
      },
      onMessage: (listener) => port.on('message', (event) => listener(event.data)),
    };
  }
  const send = proc.send?.bind(proc);
  if (!send || !proc.connected) return undefined;
  return {
    send: (message) => new Promise((resolve, reject) => {
      send(message, undefined, undefined, (error) => (error ? reject(error) : resolve()));
    }),
    onMessage: (listener) => { proc.on('message', listener); },
  };
};

/**
 * Runs the server for a parent process: tells it `ready` or `failed`, and on `shutdown` stops everything,
 * tells it `stopped`, and exits. Passes it the notices for the user and answers its requests (a backup, the overlay
 * URLs); a request before `ready` or after `shutdown` fails. A shutdown that arrives while the server starts waits for it. The parent builds the
 * whole environment: .env is not read (next to a bundle it would belong to someone else).
 */
export const runEmbeddedServer = async (parent: ParentChannel, exit: (code: number) => void): Promise<void> => {
  skipEnvFile();
  let server: RunningServer | undefined;
  let shutdownRequested = false;

  const shutdown = async (running: RunningServer) => {
    let code = 0;
    try {
      await running.stop();
    } catch (error) {
      logger.error('Shutdown failed:', error);
      code = 1;
    }
    await parent.send({ type: 'stopped' }).catch(() => undefined);
    exit(code);
  };

  const answer = async (request: Exclude<ServerControlMessage, { type: 'shutdown' }>): Promise<ServerProcessMessage> => {
    const running = shutdownRequested ? undefined : server;
    if (!running) return { type: 'request-failed', id: request.id, message: 'The server is not running.' };
    try {
      if (request.type === 'backup') return { type: 'backup-done', id: request.id, file: await running.backup(request.label) };
      return { type: 'overlay-urls', id: request.id, urls: await running.overlayUrls() };
    } catch (error) {
      logger.error(`The ${request.type} request failed:`, error);
      return { type: 'request-failed', id: request.id, message: error instanceof Error ? error.message : String(error) };
    }
  };

  parent.onMessage((message) => {
    const parsed = serverControlMessageSchema.safeParse(message);
    if (!parsed.success) return;
    const control = parsed.data;
    if (control.type !== 'shutdown') {
      void answer(control).then((reply) => parent.send(reply)).catch(() => undefined);
      return;
    }
    if (shutdownRequested) return;
    shutdownRequested = true;
    if (server) void shutdown(server);
  });

  try {
    server = await runServer({
      onNotice: (notice) => { void parent.send({ type: 'notice', notice }).catch(() => undefined); },
    });
  } catch (error) {
    const failure = error instanceof ServerStartError
      ? { reason: error.reason, message: error.message }
      : { reason: 'unknown' as const, message: error instanceof Error ? error.message : String(error) };
    if (!(error instanceof ServerStartError)) logger.error('Server startup failed:', error);
    await parent.send({ type: 'failed', ...failure }).catch(() => undefined);
    exit(1);
    return;
  }
  await parent.send({ type: 'ready', url: server.url, channels: server.channels, telemetry: server.telemetry() }).catch(() => undefined);
  if (shutdownRequested) await shutdown(server);
};
