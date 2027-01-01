import type { IncomingMessage, Server } from 'http';
import type { Duplex } from 'stream';
import WebSocket, { WebSocketServer } from 'ws';
import logger from '@runge-bot/core/utils/logger';
import { BOT_EVENT_COMMAND_EXECUTED } from '@runge-bot/core/configuration/botEvents';
import { OVERLAY_KEY_PARAM, OVERLAY_SOURCE_PARAM, overlaySourceSchema, type OverlayPreview, type OverlaySource } from '@runge-bot/contracts/overlay';
import type { ChannelOverlay, ChannelOverlays, CommandExecutedEvent, DelayedResponse } from '@runge-bot/core/domain/channel';
import type { ChannelRepository, OverlayRepository } from '@runge-bot/core/domain/ports';
import { overlayTriggerKey } from '@runge-bot/contracts/overlay';

const MAX_COMMAND_EVENT_BYTES = 16 * 1024;
const MAX_COMMAND_EVENT_TEXT_LENGTH = 2_000;
/** Close code for a connection whose overlay token is unknown or was regenerated. */
const POLICY_VIOLATION = 1008;
/** Upgrade requests under this path belong to the API, not to the overlays. */
const API_PATH_PREFIX = '/api/';
/** The overlays only send short notices. */
const MAX_OVERLAY_MESSAGE_BYTES = 4 * 1024;
const EVENTS_PATH = /^\/events\/([^/?#]+)$/;

/** What a connection is for, from the query of its address: the alerts unless it says something else. */
const readSource = (query: URLSearchParams): OverlaySource => {
  const parsed = overlaySourceSchema.safeParse(query.get(OVERLAY_SOURCE_PARAM));
  return parsed.success ? parsed.data : 'alerts';
};

const PING_MS = 15_000;

/** Ends a connection that no longer answers. */
const watchConnection = (ws: WebSocket): ReturnType<typeof setInterval> => {
  let alive = true;
  ws.on('pong', () => { alive = true; });
  const timer = setInterval(() => {
    if (!alive) {
      ws.terminate();
      return;
    }
    alive = false;
    ws.ping();
  }, PING_MS);
  return timer.unref();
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
        !/(?:token|secret|password|authorization|credential|api[_-]?key|e-?mail|refresh)/i.test(name)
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

/**
 * The COMMAND_EXECUTED message, with the keys of the overlay triggers it fires (overlayTriggerKey).
 * Past the size limit the bulky fields are truncated; the triggers always go whole.
 */
const serializeCommandEvent = (event: CommandExecutedEvent, overlayTriggers: string[]): string => {
  const key = event.command ? sanitizeCommandEventText(event.command, 100) : null;
  const value: Record<string, unknown> = {
    source: event.source,
    overlayTriggers,
    data: sanitizeCommandEventData(event.data),
    ...(event.user ? { user: sanitizeCommandEventData(event.user) } : {}),
    ...(event.commandValue === undefined ? {} : { commandValue: sanitizeCommandEventText(event.commandValue, 4_000) }),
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
    if (event.commandValue !== undefined) value.commandValue = sanitizeCommandEventText(event.commandValue, 400);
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

/** One open overlay, for what is sent to it alone. */
export interface OverlayConnection {
  source: OverlaySource;
  send: (payload: string) => void;
  /** Closes it for good: the page does not connect again. */
  close: () => void;
}

/** Hears what the open overlays say. */
export interface OverlayListener {
  /** `message` is parsed JSON of any shape. */
  overlayMessage: (channelId: number, connection: OverlayConnection, message: unknown) => void;
  overlayClosed: (channelId: number, connection: OverlayConnection) => void;
}

export interface BotEventsServerOptions {
  listeners?: readonly OverlayListener[];
  /** Also told of every command that ran (redacted like the overlay events), with or without overlays. */
  onCommandExecuted?: (channelId: number, event: { command: string | null; source: CommandExecutedEvent['source']; response: string }) => void;
  /** Told when a page of the overlay opens or closes. */
  onConnectionsChange?: (channelId: number) => void;
  /** Told when a page of the overlay connects. */
  onOverlayOpened?: (channelId: number) => void;
  /** Told when an alert reached at least one overlay of the channel. */
  onOverlayAlert?: (channelId: number) => void;
  /** Whether this key opens the player of RungeBot (`source=panel`), which nobody else may be. */
  isPanelKey?: (channelId: number, key: string | null) => boolean;
}

/**
 * WebSocket server that pushes events to the overlays, mounted on the HTTP server's upgrade requests
 * (it has no port of its own). Each overlay connects to /events/<overlay_token> and only receives
 * the events of that token's channel; a channel may have several overlays. What an overlay says
 * (how the music goes) is for the listeners.
 */
export class BotEventsServer implements ChannelOverlays {
  /** Open overlays by channel ID, each with the token it connected with and what it is for. */
  private readonly overlays = new Map<number, Map<WebSocket, { token: string; source: OverlaySource }>>();
  /** When each trigger with a cooldown last sent an alert (by trigger ID). */
  private readonly lastAlerts = new Map<number, number>();
  private server: WebSocketServer | undefined;
  private detach: (() => void) | undefined;

  constructor(
    private readonly channels: Pick<ChannelRepository, 'getChannelIdByOverlayToken' | 'getOverlayToken'>,
    private readonly overlay: Pick<OverlayRepository, 'findEnabledTriggers'>,
    private readonly options: BotEventsServerOptions = {},
  ) {}

  /** Accepts overlays through the upgrade requests of an HTTP server. Call stop() before closing it. */
  public attach(httpServer: Server): void {
    if (this.server) throw new Error('The overlay events server is already attached.');
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_OVERLAY_MESSAGE_BYTES });
    this.server = wss;
    wss.on('connection', (ws, request: IncomingMessage) => {
      ws.on('error', (err) => {
        logger.error('WebSocket error:', err);
      });
      this.accept(wss, ws, request).catch((error: unknown) => {
        logger.error('Could not accept the overlay connection:', error);
        ws.terminate();
      });
    });
    const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      // The panel's WebSocket (/api/events) has its own server.
      if (request.url?.startsWith(API_PATH_PREFIX)) return;
      wss.handleUpgrade(request, socket, head, (ws) => wss.emit('connection', ws, request));
    };
    httpServer.on('upgrade', onUpgrade);
    this.detach = () => httpServer.off('upgrade', onUpgrade);
    logger.info('Overlay events WebSocket ready at /events/<overlay token>.');
  }

  /** Which pages of the overlay are open. The panel's own preview never connects. */
  public getConnections(channelId: number): { alerts: boolean; music: boolean } {
    const open = [...this.overlays.get(channelId)?.values() ?? []];
    return { alerts: open.some(({ source }) => source === 'alerts'), music: open.some(({ source }) => source === 'music') };
  }

  /** Stops accepting overlays and closes every overlay connection. */
  public async stop(): Promise<void> {
    this.detach?.();
    this.detach = undefined;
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
   * Sends a COMMAND_EXECUTED message to every overlay of the channel, only when it fires an enabled
   * trigger: what fires nothing never reaches the overlay (its custom HTML runs JavaScript). Overlays
   * that connected with a token the channel no longer has are closed instead. A trigger in its
   * cooldown is left out: only the alert is held back, the command or event already ran. Never rejects.
   */
  public async sendCommandExecuted(channelId: number, event: CommandExecutedEvent): Promise<void> {
    const name = event.command ?? event.event?.key ?? 'unknown';
    try {
      this.options.onCommandExecuted?.(channelId, {
        command: event.command ? sanitizeCommandEventText(event.command, 100) : null,
        source: event.source,
        response: sanitizeCommandEventText(event.response, MAX_COMMAND_EVENT_TEXT_LENGTH),
      });
      const overlays = this.overlays.get(channelId);
      if (!overlays?.size) {
        logger.info('No overlay connected to the channel. Command event not sent.');
        return;
      }
      const now = Date.now();
      const found = await this.overlay.findEnabledTriggers(channelId, event.overlayTriggers);
      const enabled = found.filter(({ id, cooldownSeconds }) => !(cooldownSeconds > 0 && now - (this.lastAlerts.get(id) ?? -Infinity) < cooldownSeconds * 1000));
      const payload = enabled.length ? serializeCommandEvent(event, enabled.map(overlayTriggerKey)) : undefined;
      const currentToken = await this.channels.getOverlayToken(channelId);
      let sent = 0;
      for (const [ws, { token, source }] of overlays) {
        if (token !== currentToken) {
          logger.info('Closing an overlay whose token was regenerated.');
          this.forget(channelId, ws);
          ws.close(POLICY_VIOLATION, 'Overlay token regenerated');
        } else if (payload && source === 'alerts' && ws.readyState === WebSocket.OPEN) {
          ws.send(payload);
          sent++;
        }
      }
      if (!payload) {
        const reason = found.length ? 'Overlay trigger in cooldown for' : 'No overlay trigger for';
        logger.info(`${reason} ${sanitizeCommandEventText(name, 100)}. Command event not sent.`);
      }
      if (sent) for (const { id, cooldownSeconds } of enabled) if (cooldownSeconds > 0) this.lastAlerts.set(id, now);
      if (sent) this.options.onOverlayAlert?.(channelId);
      if (sent) logger.info(`Overlay event sent: ${sanitizeCommandEventText(name, 100)} (${event.source}) to ${sent} overlay(s).`);
    } catch (error) {
      logger.error('Could not send the overlay event:', error instanceof Error ? error.message : error);
    }
  }

  /** Sends an authenticated panel preview to every currently connected overlay of the alerts of this channel. */
  public async sendPreview(channelId: number, preview: OverlayPreview): Promise<void> {
    const overlays = this.overlays.get(channelId);
    if (!overlays?.size) return;
    const currentToken = await this.channels.getOverlayToken(channelId);
    if (!currentToken) return;
    const payload = JSON.stringify({ ...preview, token: currentToken });
    if (Buffer.byteLength(payload, 'utf8') > 512 * 1024) throw new Error('Overlay preview payload is too large.');
    for (const [ws, { token, source }] of overlays) {
      if (token !== currentToken) {
        this.forget(channelId, ws);
        ws.close(POLICY_VIOLATION, 'Overlay token regenerated');
      } else if (source === 'alerts' && ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  }

  /** Tells connected overlays to refetch their bearer-token configuration after a panel change. */
  public sendOverlayConfigChanged(channelId: number): void {
    const overlays = this.overlays.get(channelId);
    if (!overlays) return;
    const payload = JSON.stringify({ type: 'OVERLAY_CONFIG_CHANGED' });
    for (const ws of overlays.keys()) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(payload, (error) => {
            if (error) logger.error('Could not send the overlay configuration update:', error.message);
          });
        } catch (error) {
          logger.error('Could not send the overlay configuration update:', error instanceof Error ? error.message : error);
        }
      }
    }
  }

  /** Registers a connection under its channel when its path has a known overlay token, or closes it. */
  private async accept(wss: WebSocketServer, ws: WebSocket, request: IncomingMessage): Promise<void> {
    const [pathname = '', search = ''] = (request.url ?? '').split('?', 2);
    const token = EVENTS_PATH.exec(pathname)?.[1];
    const query = new URLSearchParams(search);
    const source = readSource(query);
    const channelId = token ? await this.channels.getChannelIdByOverlayToken(token) : undefined;
    if (!token || channelId === undefined) {
      logger.error('Overlay connection with an unknown token. Disconnecting.');
      ws.close(POLICY_VIOLATION, 'Unknown overlay token');
      return;
    }
    if (source === 'panel' && !this.options.isPanelKey?.(channelId, query.get(OVERLAY_KEY_PARAM))) {
      ws.close(POLICY_VIOLATION, 'The music does not play here any more');
      return;
    }
    // The server stopped, or the overlay left, while the token was looked up.
    if (this.server !== wss || ws.readyState !== WebSocket.OPEN) {
      ws.terminate();
      return;
    }
    const overlays = this.overlays.get(channelId) ?? new Map<WebSocket, { token: string; source: OverlaySource }>();
    overlays.set(ws, { token, source });
    this.overlays.set(channelId, overlays);
    logger.info('Overlay connected.');
    // The panel's player is not the person's OBS.
    if (source !== 'panel') this.options.onOverlayOpened?.(channelId);
    this.options.onConnectionsChange?.(channelId);
    const { listeners = [] } = this.options;
    const connection: OverlayConnection = {
      source,
      send: (payload) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(payload, (error) => { if (error) logger.error('Could not send to the overlay:', error.message); });
      },
      close: () => ws.close(POLICY_VIOLATION, 'The music does not play here any more'),
    };
    ws.on('message', (data, isBinary) => {
      // One whose token was regenerated is closing: it says nothing about the channel any more.
      if (!listeners.length || isBinary || ws.readyState !== WebSocket.OPEN) return;
      let message: unknown;
      try { message = JSON.parse(String(data)); } catch { return; }
      for (const listener of listeners) listener.overlayMessage(channelId, connection, message);
    });
    // While it plays no overlay does: one that is gone without a word (a computer that went to sleep) must not keep them silent.
    const check = source === 'panel' ? watchConnection(ws) : undefined;
    ws.on('close', () => {
      clearInterval(check);
      this.forget(channelId, ws);
      for (const listener of listeners) listener.overlayClosed(channelId, connection);
      this.options.onConnectionsChange?.(channelId);
      logger.info('Overlay disconnected.');
    });
  }

  /** Closes every overlay of a channel right away (its token was regenerated). */
  public disconnectChannel(channelId: number): void {
    const overlays = this.overlays.get(channelId);
    if (!overlays) return;
    this.overlays.delete(channelId);
    for (const ws of overlays.keys()) ws.close(POLICY_VIOLATION, 'Overlay token regenerated');
    logger.info(`Closed ${overlays.size} overlay(s) whose token was regenerated.`);
  }

  private forget(channelId: number, ws: WebSocket): void {
    const overlays = this.overlays.get(channelId);
    overlays?.delete(ws);
    if (overlays && !overlays.size) this.overlays.delete(channelId);
  }
}
