import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common';
import { SaveTimer, saveTimerSchema, Timer } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { ChannelChanges } from '../channelChanges';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

/** The timers of a channel. Every change reschedules the channel's timers in the bot. */
@Controller('api/channels/:channelId/timers')
@UseGuards(PanelGuard)
export class TimersController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
    @Inject(ChannelChanges) private readonly changes: ChannelChanges,
  ) {}

  @Get()
  list(@CurrentChannel() channel: PanelChannel): Promise<Timer[]> {
    return this.repos.chatTimers.getChatTimers(channel.databaseId);
  }

  /** Creates or replaces the timer with that name. */
  @Put(':name')
  async save(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(saveTimerSchema)) body: SaveTimer,
  ): Promise<Timer> {
    const timer = await runUseCase(() => this.services.timers.addTimer(channel.databaseId, name, body.intervalMinutes, body.action, body.description, body.minChatLines));
    await this.changes.timersChanged(channel.databaseId);
    return timer;
  }

  @Delete(':name')
  @HttpCode(204)
  async remove(@CurrentChannel() channel: PanelChannel, @Param('name') name: string): Promise<void> {
    await runUseCase(() => this.services.timers.removeTimer(channel.databaseId, name));
    await this.changes.timersChanged(channel.databaseId);
  }
}
