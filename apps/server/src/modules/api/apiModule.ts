import { Module } from '@nestjs/common';
import { HealthController } from './healthController';
import { OverlayController } from './overlayController';
import { OverlayEventsGateway } from './overlayEventsGateway';

/** Everything served over HTTP: health, the overlay pages, and the overlay events WebSocket. */
@Module({
  controllers: [HealthController, OverlayController],
  providers: [OverlayEventsGateway],
})
export class ApiModule {}
