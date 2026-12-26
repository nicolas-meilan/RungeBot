import WebSocket from 'ws';
import logger from '@runge-bot/core/utils/logger';

/** A socket that Twitch does not welcome in this time is given up. */
export const WELCOME_TIMEOUT_MS = 20_000;
/** Added to the keepalive time Twitch announces, so a late message does not count as a lost connection. */
export const KEEPALIVE_MARGIN_MS = 10_000;

/** A message of the EventSub WebSocket, as Twitch sends it. */
export interface EventSubFrame {
  type?: unknown;
  metadata?: { message_type?: unknown; message_id?: unknown };
  payload?: {
    session?: { id?: unknown; keepalive_timeout_seconds?: unknown; reconnect_url?: unknown };
    subscription?: { type?: unknown; status?: unknown };
    event?: unknown;
  };
}

interface EventSubSocketHandlers {
  onFrame: (frame: EventSubFrame) => Promise<void>;
  /** The connection ended or went silent. Called at most once, and never after close(). */
  onLost: () => void;
}

/**
 * One EventSub WebSocket. A connection cut on the way (a network drop) may stay open here without
 * ever closing, so it also counts as lost when Twitch stays silent for longer than the keepalive
 * time of its welcome: with nothing to tell, Twitch sends a keepalive.
 */
export class EventSubSocket {
  private readonly ws: WebSocket;
  private silenceLimitMs = WELCOME_TIMEOUT_MS;
  private silence?: ReturnType<typeof setTimeout>;
  private ended = false;

  public constructor(url: string, private readonly handlers: EventSubSocketHandlers) {
    const ws = new WebSocket(url);
    this.ws = ws;
    this.waitForMessage();
    ws.on('open', () => logger.info('Twitch websocket connected'));
    ws.on('message', (message) => void this.receive(message.toString()));
    ws.on('error', () => logger.error('Error in webSocket'));
    ws.on('close', (code) => {
      logger.warn(`Twitch websocket closed (code ${code}).`);
      this.lose();
    });
  }

  /** Closes the socket for good: no more messages, and it does not count as lost. */
  public close(): void {
    if (this.end()) this.ws.close();
  }

  public send(frame: unknown): void {
    this.ws.send(JSON.stringify(frame));
  }

  private async receive(text: string): Promise<void> {
    this.waitForMessage();
    try {
      const frame = JSON.parse(text) as EventSubFrame;
      if (frame.metadata?.message_type === 'session_welcome') {
        const seconds = Number(frame.payload?.session?.keepalive_timeout_seconds);
        if (seconds > 0) this.silenceLimitMs = seconds * 1_000 + KEEPALIVE_MARGIN_MS;
        this.waitForMessage();
      }
      await this.handlers.onFrame(frame);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown websocket processing error.';
      logger.error(`Error processing Twitch websocket message: ${errorMessage}`);
    }
  }

  private waitForMessage(): void {
    clearTimeout(this.silence);
    this.silence = setTimeout(() => {
      logger.warn(`Twitch websocket silent for ${this.silenceLimitMs / 1_000} seconds: the connection is lost.`);
      this.lose();
    }, this.silenceLimitMs);
  }

  private lose(): void {
    if (!this.end()) return;
    // The other side does not answer: a normal close would wait for it.
    this.ws.terminate();
    this.handlers.onLost();
  }

  /** Stops listening. False when it had already ended. */
  private end(): boolean {
    if (this.ended) return false;
    this.ended = true;
    clearTimeout(this.silence);
    this.ws.removeAllListeners();
    // Closing a socket that is still connecting emits an error, which would end the process without a listener.
    this.ws.on('error', () => undefined);
    return true;
  }
}
