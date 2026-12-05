import WebSocket, { WebSocketServer } from 'ws';
import logger from '../utils/logger';
import { getAppConfig } from '../config/appConfig';
import {
  BOT_EVENT_COMMAND_EXECUTED,
  BOT_EVENT_PASSWORD,
  BOT_EVENT_WRONG_PASSWORD,
} from '../configuration/botEvents';

const MAX_RETRIES = 5;
const RETRIES_TIME = 5000;
const MAX_COMMAND_EVENT_BYTES = 16 * 1024;
const MAX_COMMAND_EVENT_TEXT_LENGTH = 2_000;

let activeSocket: WebSocket | null = null;
let retryCount = 0;
let server: WebSocketServer | undefined;
let retryTimeout: ReturnType<typeof setTimeout> | undefined;

type CommandExecutedEvent = {
  command: string | null;
  source: 'chat' | 'event' | 'command';
  data: unknown;
  response: string;
  endpointResponse?: unknown;
  endpointError?: unknown;
  event?: {
    key: string;
    sourceType: 'eventsub' | 'powerup';
    twitchSource: string;
    action: string;
    username: string;
    message: string;
    messageId?: string;
  };
};

const sanitizeCommandEventText = (value: string, limit: number): string => value
  .split('')
  .filter((character) => {
    const code = character.charCodeAt(0);
    return code > 0x1f && (code < 0x7f || code > 0x9f);
  })
  .join('')
  .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
  .replace(
    /\b(TWITCH_[A-Z0-9_]+|VALORANT_API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|CLIENT_SECRET|API[_-]?KEY|AUTHORIZATION)\s*[:=]\s*[^\s,;]+/gi,
    '$1=[redacted]',
  )
  .slice(0, limit);

const sanitizeCommandEventData = (value: unknown, depth = 0): unknown => {
  if (depth > 8) return '[truncated]';
  if (typeof value === 'string') return sanitizeCommandEventText(value.trim(), 400);
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((child) => sanitizeCommandEventData(child, depth + 1));
  }
  if (!value || typeof value !== 'object') return undefined;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([name]) => (
        !/(?:token|secret|password|authorization|credential|api[_-]?key)/i.test(name)
        && !['__proto__', 'prototype', 'constructor'].includes(name)
      ))
      .slice(0, 50)
      .map(([name, child]) => [
        sanitizeCommandEventText(name, 100),
        sanitizeCommandEventData(child, depth + 1),
      ]),
  );
};

/** Starts the password-protected WebSocket server for the overlay. Retries when it cannot start. */
export function startBotEventsServer() {
  try {
    const { botEventsPassword, botEventsPort } = getAppConfig().overlay;
    const wss = new WebSocketServer({ port: botEventsPort ?? 0 });
    server = wss;
    logger.info(`WebSocket server started on port ${botEventsPort ?? ''}`);

    wss.on('connection', (ws) => {
      logger.info('New connection established.');

      ws.send(JSON.stringify({ type: BOT_EVENT_PASSWORD }));

      ws.on('message', (data) => {
        try {
          retryCount = 0;
          const message = data.toString('utf8');
          if (message === botEventsPassword) {
            logger.info('Correct password. Storing WebSocket connection.');
            activeSocket = ws;
          } else {
            logger.error('Incorrect password. Disconnecting.');
            ws.send(JSON.stringify({ type: BOT_EVENT_WRONG_PASSWORD }));
            ws.close();
          }
        } catch (error) {
          logger.error('Error processing message:', error);
        }
      });

      ws.on('close', () => {
        logger.info('Connection closed.');
        if (ws === activeSocket) activeSocket = null;
      });

      ws.on('error', (err) => {
        logger.error('WebSocket error:', err);
      });
    });
  } catch {
    logger.error('WebSocket server error:');
    if (retryCount < MAX_RETRIES) {
      retryCount++;
      logger.info(`Retrying to start WebSocket server... Attempt ${retryCount}/${MAX_RETRIES}`);
      retryTimeout = setTimeout(startBotEventsServer, RETRIES_TIME);
    } else {
      logger.error('Max retries reached. WebSocket server failed to start.');
    }
  }
}

/** Closes the overlay WebSocket server and its connections, and cancels a pending restart. */
export const stopBotEventsServer = async (): Promise<void> => {
  if (retryTimeout) clearTimeout(retryTimeout);
  retryTimeout = undefined;
  activeSocket = null;
  const wss = server;
  server = undefined;
  if (!wss) return;
  wss.clients.forEach((client) => client.terminate());
  await new Promise<void>((resolve) => { wss.close(() => resolve()); });
};

const webSocketErrorHandler = <T extends Array<unknown>>(callback: (...args: T) => Promise<void>) => async (...args: T): Promise<void> => {
  try {
    await callback(...args);
  } catch {
    logger.error('WebSocket Error');
    startBotEventsServer();
  }
};

export const sendEventCommandExecuted = webSocketErrorHandler<[
  event: CommandExecutedEvent,
]>(async (event) => {
  if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) {
    logger.info('No active WebSocket connection. Command event not sent.');
    return;
  }

  const key = event.command ? sanitizeCommandEventText(event.command, 100) : null;
  const value: Record<string, unknown> = {
    source: event.source,
    data: sanitizeCommandEventData(event.data),
    response: sanitizeCommandEventText(event.response, MAX_COMMAND_EVENT_TEXT_LENGTH),
    ...(event.event ? { event: sanitizeCommandEventData(event.event) } : {}),
    ...(event.endpointResponse === undefined
      ? {}
      : { endpointResponse: sanitizeCommandEventData(event.endpointResponse) }),
    ...(event.endpointError === undefined
      ? {}
      : { endpointError: sanitizeCommandEventData(event.endpointError) }),
  };
  const serialize = () => JSON.stringify({ type: BOT_EVENT_COMMAND_EXECUTED, key, value });
  let serializedPayload = serialize();
  if (Buffer.byteLength(serializedPayload, 'utf8') > MAX_COMMAND_EVENT_BYTES) {
    value.data = { truncated: true };
    value.response = sanitizeCommandEventText(event.response, 400);
    if (event.event !== undefined) value.event = { truncated: true };
    if (event.endpointResponse !== undefined) value.endpointResponse = { truncated: true };
    if (event.endpointError !== undefined) value.endpointError = { truncated: true };
    serializedPayload = serialize();
  }
  if (Buffer.byteLength(serializedPayload, 'utf8') > MAX_COMMAND_EVENT_BYTES) {
    throw new Error('Command event payload exceeded the WebSocket size limit.');
  }

  activeSocket.send(serializedPayload);
  logger.info(`Overlay event sent: ${key ?? event.event?.key ?? 'unknown'} (${event.source}).`);
});
