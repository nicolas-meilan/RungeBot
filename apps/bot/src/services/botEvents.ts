import type { IncomingMessage } from 'http';
import WebSocket, { WebSocketServer } from 'ws';
import logger from '@twitch-bot/core/utils/logger';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import { BOT_EVENT_COMMAND_EXECUTED } from '@twitch-bot/core/configuration/botEvents';
import type { ChannelOverlay, ChannelOverlays, CommandExecutedEvent, DelayedResponse } from '@twitch-bot/core/domain/channel';
import type { ChannelRepository } from '@twitch-bot/core/domain/ports';

const MAX_RETRIES = 5;
const RETRIES_TIME = 5000;
const MAX_COMMAND_EVENT_BYTES = 16 * 1024;
const MAX_COMMAND_EVENT_TEXT_LENGTH = 2_000;
/** Close code for a connection whose overlay token is unknown or was regenerated. */
const POLICY_VIOLATION = 1008;
const EVENTS_PATH = /^\/events\/([^/?#]+)$/;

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

const sanitizeDelayedResponses = (delayed: DelayedResponse[], maxLength: number) => delayed.map(
  ({ delaySeconds, text }) => ({ delaySeconds, text: sanitizeCommandEventText(text, maxLength) }),
);

const serializeCommandEvent = (event: CommandExecutedEvent): string => {
  const key = event.command ? sanitizeCommandEventText(event.command, 100) : null;
  const value: Record<string, unknown> = {
    source: event.source,
    data: sanitizeCommandEventData(event.data),
    response: sanitizeCommandEventText(event.response, MAX_COMMAND_EVENT_TEXT_LENGTH),
    ...(event.silentResponse === undefined
      ? {}
      : { silentResponse: sanitizeCommandEventText(event.silentResponse, MAX_COMMAND_EVENT_TEXT_LENGTH) }),
    ...(event.delayedResponses === undefined
      ? {}
      : { delayedResponses: sanitizeDelayedResponses(event.delayedResponses, MAX_COMMAND_EVENT_TEXT_LENGTH) }),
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
    if (event.silentResponse !== undefined) value.silentResponse = sanitizeCommandEventText(event.silentResponse, 400);
    if (event.delayedResponses !== undefined) value.delayedResponses = sanitizeDelayedResponses(event.delayedResponses, 400);
    if (event.event !== undefined) value.event = { truncated: true };
    if (event.endpointResponse !== undefined) value.endpointResponse = { truncated: true };
    if (event.endpointError !== undefined) value.endpointError = { truncated: true };
    serializedPayload = serialize();
  }
  if (Buffer.byteLength(serializedPayload, 'utf8') > MAX_COMMAND_EVENT_BYTES) {
    throw new Error('Command event payload exceeded the WebSocket size limit.');
  }
  return serializedPayload;
};

/**
 * WebSocket server that pushes events to the overlays. Each overlay connects to
 * /events/<overlay_token> and only receives the events of that token's channel; a channel may have
 * several overlays. Messages only go from the server to the overlays.
 */
export class BotEventsServer implements ChannelOverlays {
  /** Open overlays by channel ID, each with the token it connected with. */
  private readonly overlays = new Map<number, Map<WebSocket, string>>();
  private server: WebSocketServer | undefined;
  private retryCount = 0;
  private retryTimeout: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly channels: Pick<ChannelRepository, 'getChannelIdByOverlayToken' | 'getOverlayToken'>) {}

  /** Starts listening on BOT_EVENTS_PORT. Retries when it cannot start. */
  public start(): void {
    try {
      const { botEventsPort } = getAppConfig().overlay;
      const wss = new WebSocketServer({ port: botEventsPort ?? 0 });
      this.server = wss;
      this.retryCount = 0;
      logger.info(`WebSocket server started on port ${botEventsPort ?? ''}`);
      wss.on('connection', (ws, request) => {
        ws.on('error', (err) => {
          logger.error('WebSocket error:', err);
        });
        this.accept(wss, ws, request).catch((error: unknown) => {
          logger.error('Could not accept the overlay connection:', error);
          ws.terminate();
        });
      });
    } catch {
      logger.error('WebSocket server error:');
      if (this.retryCount < MAX_RETRIES) {
        this.retryCount++;
        logger.info(`Retrying to start WebSocket server... Attempt ${this.retryCount}/${MAX_RETRIES}`);
        this.retryTimeout = setTimeout(() => this.start(), RETRIES_TIME);
      } else {
        logger.error('Max retries reached. WebSocket server failed to start.');
      }
    }
  }

  /** Closes the server and every overlay connection, and cancels a pending restart. */
  public async stop(): Promise<void> {
    if (this.retryTimeout) clearTimeout(this.retryTimeout);
    this.retryTimeout = undefined;
    this.overlays.clear();
    const wss = this.server;
    this.server = undefined;
    if (!wss) return;
    wss.clients.forEach((client) => client.terminate());
    await new Promise<void>((resolve) => { wss.close(() => resolve()); });
  }

  public forChannel(channelId: number): ChannelOverlay {
    return { commandExecuted: (event) => this.sendCommandExecuted(channelId, event) };
  }

  /**
   * Sends a COMMAND_EXECUTED message to every overlay of the channel. Overlays that connected with
   * a token the channel no longer has are closed instead. Never rejects.
   */
  public async sendCommandExecuted(channelId: number, event: CommandExecutedEvent): Promise<void> {
    const name = event.command ?? event.event?.key ?? 'unknown';
    try {
      const overlays = this.overlays.get(channelId);
      if (!overlays?.size) {
        logger.info('No overlay connected to the channel. Command event not sent.');
        return;
      }
      const payload = serializeCommandEvent(event);
      const currentToken = await this.channels.getOverlayToken(channelId);
      let sent = 0;
      for (const [ws, token] of overlays) {
        if (token !== currentToken) {
          logger.info('Closing an overlay whose token was regenerated.');
          this.forget(channelId, ws);
          ws.close(POLICY_VIOLATION, 'Overlay token regenerated');
        } else if (ws.readyState === WebSocket.OPEN) {
          ws.send(payload);
          sent++;
        }
      }
      if (sent) logger.info(`Overlay event sent: ${sanitizeCommandEventText(name, 100)} (${event.source}) to ${sent} overlay(s).`);
    } catch (error) {
      logger.error('Could not send the overlay event:', error instanceof Error ? error.message : error);
    }
  }

  /** Registers a connection under its channel when its path has a known overlay token, or closes it. */
  private async accept(wss: WebSocketServer, ws: WebSocket, request: IncomingMessage): Promise<void> {
    const token = EVENTS_PATH.exec(request.url ?? '')?.[1];
    const channelId = token ? await this.channels.getChannelIdByOverlayToken(token) : undefined;
    if (!token || channelId === undefined) {
      logger.error('Overlay connection with an unknown token. Disconnecting.');
      ws.close(POLICY_VIOLATION, 'Unknown overlay token');
      return;
    }
    // The server stopped, or the overlay left, while the token was looked up.
    if (this.server !== wss || ws.readyState !== WebSocket.OPEN) {
      ws.terminate();
      return;
    }
    const overlays = this.overlays.get(channelId) ?? new Map<WebSocket, string>();
    overlays.set(ws, token);
    this.overlays.set(channelId, overlays);
    logger.info('Overlay connected.');
    ws.on('close', () => {
      this.forget(channelId, ws);
      logger.info('Overlay disconnected.');
    });
  }

  private forget(channelId: number, ws: WebSocket): void {
    const overlays = this.overlays.get(channelId);
    overlays?.delete(ws);
    if (overlays && !overlays.size) this.overlays.delete(channelId);
  }
}
