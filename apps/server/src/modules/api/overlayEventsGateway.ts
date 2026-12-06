import { BeforeApplicationShutdown, Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { BotEventsServer } from '../../services/botEvents';

/** Mounts the overlay events WebSocket (/events/<overlay_token>) on the server's HTTP port. */
@Injectable()
export class OverlayEventsGateway implements OnApplicationBootstrap, BeforeApplicationShutdown {
  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(BotEventsServer) private readonly botEvents: BotEventsServer,
  ) {}

  onApplicationBootstrap(): void {
    this.botEvents.attach(this.adapterHost.httpAdapter.getHttpServer());
  }

  /** Closes the overlays before the HTTP server, which would otherwise wait for them. */
  async beforeApplicationShutdown(): Promise<void> {
    await this.botEvents.stop();
  }
}
