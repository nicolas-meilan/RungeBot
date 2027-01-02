import type { IncomingMessage, Server } from 'http';
import type { Duplex } from 'stream';
import { BeforeApplicationShutdown, Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import logger from '@runge-bot/core/utils/logger';
import WebSocket, { WebSocketServer } from 'ws';
import { EventBus, type InternalPanelEvent } from '../../services/eventBus';
import { PanelAccess } from './panelAccess';
import { PanelSessions } from './panelSessions';
import { hasForeignOrigin } from './requests';

export const PANEL_EVENTS_PATH = '/api/events';
/** Close code for a connection whose session ended. */
const POLICY_VIOLATION = 1008;

const refuse = (socket: Duplex, status: number, reason: string): void => {
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
};

/**
 * The panel's live events (/api/events) on the server's HTTP port: a WebSocket per open panel, with
 * the session cookie, that receives the EventBus events of the channels the session can manage.
 * Messages only go from the server to the panel.
 */
@Injectable()
export class PanelEventsGateway implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly clients = new Map<WebSocket, string>();
  private wss: WebSocketServer | undefined;
  private detach: (() => void) | undefined;

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(EventBus) private readonly events: EventBus,
    @Inject(PanelSessions) private readonly sessions: PanelSessions,
    @Inject(PanelAccess) private readonly access: PanelAccess,
  ) {}

  onApplicationBootstrap(): void {
    const httpServer: Server = this.adapterHost.httpAdapter.getHttpServer();
    const wss = new WebSocketServer({ noServer: true });
    this.wss = wss;
    const onUpgrade = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (new URL(request.url ?? '/', 'http://localhost').pathname !== PANEL_EVENTS_PATH) return;
      // A page of another site may open a WebSocket here: the browser sends its Origin.
      if (hasForeignOrigin(request)) {
        refuse(socket, 403, 'Forbidden');
        return;
      }
      let session;
      try {
        session = await this.sessions.fromRequest(request);
      } catch (error) {
        logger.error('Could not read a panel session:', error instanceof Error ? error.message : error);
        refuse(socket, 500, 'Internal Server Error');
        return;
      }
      if (!session) {
        refuse(socket, 401, 'Unauthorized');
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        this.clients.set(ws, session.id);
        ws.on('error', (error) => logger.error('Panel WebSocket error:', error));
        ws.on('close', () => this.clients.delete(ws));
      });
    };
    httpServer.on('upgrade', onUpgrade);
    const unsubscribe = this.events.subscribe((event) => { void this.broadcast(event); });
    this.detach = () => {
      httpServer.off('upgrade', onUpgrade);
      unsubscribe();
    };
  }

  /** Closes the panels before the HTTP server, which would otherwise wait for them. */
  async beforeApplicationShutdown(): Promise<void> {
    this.detach?.();
    this.detach = undefined;
    const wss = this.wss;
    this.wss = undefined;
    this.clients.clear();
    if (!wss) return;
    wss.clients.forEach((client) => client.terminate());
    await new Promise<void>((resolve) => { wss.close(() => resolve()); });
  }

  /** Sends the event to every open panel whose session can manage its channel; closes the ended sessions. */
  private async broadcast(event: InternalPanelEvent): Promise<void> {
    if (!this.clients.size) return;
    // Read once for all the panels: this runs for every command of every channel.
    const channel = await this.access.findChannel(event.channelId).catch((error: unknown) => {
      logger.error('Could not send a panel event:', error instanceof Error ? error.message : error);
      return undefined;
    });
    await Promise.all([...this.clients].map(async ([ws, sessionId]) => {
      try {
        const session = await this.sessions.get(sessionId);
        if (!session) {
          this.clients.delete(ws);
          ws.close(POLICY_VIOLATION, 'Session ended');
          return;
        }
        if (ws.readyState !== WebSocket.OPEN) return;
        if (channel && this.access.canAccess(session, channel)) ws.send(JSON.stringify({ ...event, channelId: channel.publicId }));
      } catch (error) {
        logger.error('Could not send a panel event:', error instanceof Error ? error.message : error);
      }
    }));
  }
}
