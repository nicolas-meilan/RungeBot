import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common';
import { Event, eventSourceTypeSchema, SaveEvent, saveEventSchema } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

const sourceType = (value: string) => new ZodBody(eventSourceTypeSchema).transform(value);

/** The actions of a channel's Twitch events (eventsub) and channel point rewards (powerup). */
@Controller('api/channels/:channelId/events')
@UseGuards(PanelGuard)
export class EventsController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
  ) {}

  @Get()
  list(@CurrentChannel() channel: PanelChannel): Promise<Event[]> {
    return this.repos.chatEvents.getChatEvents(channel.databaseId);
  }

  /** Creates or replaces the event of a source and key. */
  @Put(':sourceType/:eventKey')
  save(
    @CurrentChannel() channel: PanelChannel,
    @Param('sourceType') rawSourceType: string,
    @Param('eventKey') eventKey: string,
    @Body(new ZodBody(saveEventSchema)) body: SaveEvent,
  ): Promise<Event> {
    return runUseCase(() => this.services.events.addEvent(channel.databaseId, sourceType(rawSourceType), eventKey, body.action, body.description, body.discord, body.cooldownSeconds));
  }

  @Delete(':sourceType/:eventKey')
  @HttpCode(204)
  async remove(
    @CurrentChannel() channel: PanelChannel,
    @Param('sourceType') rawSourceType: string,
    @Param('eventKey') eventKey: string,
  ): Promise<void> {
    await runUseCase(() => this.services.events.removeEvent(channel.databaseId, sourceType(rawSourceType), eventKey));
  }
}
