import WebSocket, { WebSocketServer } from 'ws';
import logger from '../utils/logger';
import {
  BASE_STREAM_START_TIME_MIN,
  BOT_EVENT_CLIP,
  BOT_EVENT_COMMAND_EXECUTED,
  BOT_EVENT_PASSWORD,
  BOT_EVENT_TTS,
  BOT_EVENT_WRONG_PASSWORD,
  START_STREAM_EVENT,
  TTS_MAX_CHARACTERS,
  LOTTERY_EVENT,
} from '../configuration/botEvents';
import { STRING_PARAM, TTS_MESSAGE } from '../configuration/chat';

const BOT_EVENTS_PASSWORD = process.env.BOT_EVENTS_PASSWORD || '';
const BOT_EVENTS_PORT = process.env.BOT_EVENTS_PORT || '';

const MAX_RETRIES = 5;
const RETRIES_TIME = 5000;
const MAX_COMMAND_EVENT_BYTES = 16 * 1024;
const MAX_COMMAND_EVENT_TEXT_LENGTH = 2_000;

let activeSocket: WebSocket | null = null;
let retryCount = 0;

type CommandExecutedEvent = {
  command: string | null;
  source: 'chat' | 'event';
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

function startWebSocketServer() {
  try {
    const wss = new WebSocketServer({ port: Number(BOT_EVENTS_PORT) });
    logger.info(`WebSocket server started on port ${BOT_EVENTS_PORT}`);

    wss.on('connection', (ws) => {
      logger.info('New connection established.');

      ws.send(JSON.stringify({ type: BOT_EVENT_PASSWORD }));

      ws.on('message', (data) => {
        try {
          retryCount = 0;
          const message = data.toString('utf8');
          if (message === BOT_EVENTS_PASSWORD) {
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
        if (ws === activeSocket) {
          activeSocket = null;
        }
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
      setTimeout(startWebSocketServer, RETRIES_TIME);
    } else {
      logger.error('Max retries reached. WebSocket server failed to start.');
    }
  }
}

startWebSocketServer();

const webSocketErrorHandler = <T extends Array<unknown>>(callback: (...args: T) => Promise<void>) => async (...args: T): Promise<void> => {
  try {
    await callback(...args);
  } catch {
    logger.error('WebSocket Error');
    startWebSocketServer();
  }
};

export const sendEventTTS = webSocketErrorHandler<[
  message: string,
  user?: string,
  allowLongMessage?: boolean,
]>(async (message, user, allowLongMessage = false) => {
  logger.info('Sending TTS event ...');
  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
    const parsedMessage = user
      ? TTS_MESSAGE.replace(`${STRING_PARAM}1`, user).replace(`${STRING_PARAM}2`, message)
      : message;

    const safeMessage = allowLongMessage ? parsedMessage : parsedMessage.substring(0, TTS_MAX_CHARACTERS);
    const payload = { type: BOT_EVENT_TTS, message: safeMessage };
    activeSocket.send(JSON.stringify(payload));
    logger.info('TTS message sent:', JSON.stringify(payload));
  } else {
    logger.error('No active WebSocket connection. Message not sent.');
  }
});

export const sendEventClip = webSocketErrorHandler<[
  url: string,
  duration?: string,
]>(async (url, duration = '0') => {
  logger.info('Sending CLIP event ...');
  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {

    const payload = { type: BOT_EVENT_CLIP, url, duration };
    activeSocket.send(JSON.stringify(payload));
    logger.info('CLIP message sent:', JSON.stringify(payload));
  } else {
    logger.error('No active WebSocket connection. Message not sent.');
  }
});

export const sendEventCommandExecuted = webSocketErrorHandler<[
  event: CommandExecutedEvent,
]>(async (event) => {
  if (!activeSocket || activeSocket.readyState !== WebSocket.OPEN) {
    logger.info('No active WebSocket connection. Command event not sent.');
    return;
  }

  const payload: Record<string, unknown> = {
    type: BOT_EVENT_COMMAND_EXECUTED,
    command: event.command ? sanitizeCommandEventText(event.command, 100) : null,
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
  let serializedPayload = JSON.stringify(payload);
  if (Buffer.byteLength(serializedPayload, 'utf8') > MAX_COMMAND_EVENT_BYTES) {
    payload.data = { truncated: true };
    payload.response = sanitizeCommandEventText(event.response, 400);
    if (event.event !== undefined) payload.event = { truncated: true };
    if (event.endpointResponse !== undefined) payload.endpointResponse = { truncated: true };
    if (event.endpointError !== undefined) payload.endpointError = { truncated: true };
    serializedPayload = JSON.stringify(payload);
  }
  if (Buffer.byteLength(serializedPayload, 'utf8') > MAX_COMMAND_EVENT_BYTES) {
    throw new Error('Command event payload exceeded the WebSocket size limit.');
  }

  activeSocket.send(serializedPayload);
});

export const sendEventStartStream = webSocketErrorHandler<[
  startTimeMin?: number,
]>(async (startTimeMin = BASE_STREAM_START_TIME_MIN) => {
  logger.info('Sending START_STREAM event ...');
  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {

    const payload = {
      type: START_STREAM_EVENT,
      startTimeMin,
    };
    activeSocket.send(JSON.stringify(payload));
    logger.info('START_STREAM message sent:', JSON.stringify(payload));
  } else {
    logger.error('No active WebSocket connection. Message not sent.');
  }
});

export const sendEventLotteryWinner = webSocketErrorHandler<[
  winner: string,
  users: string[],
]>(async (winner, users) => {
  logger.info('Sending LOTTERY event ...');
  if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
    const payload = { type: LOTTERY_EVENT, winner, users };
    activeSocket.send(JSON.stringify(payload));
    logger.info('LOTTERY event sent:', JSON.stringify(payload));
  } else {
    logger.error('No active WebSocket connection. Message not sent.');
  }
});

export default activeSocket;
