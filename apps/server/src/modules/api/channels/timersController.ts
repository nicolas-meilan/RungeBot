import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Put, UseGuards } from '@nestjs/common';
import { SaveTimer, saveTimerSchema, Timer } from '@twitch-bot/contracts/channels';
import type { PanelChannel } from '@twitch-bot/contracts/session';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import type { Services } from '@twitch-bot/core/useCases/index';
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
    return this.repos.chatTimers.getChatTimers(channel.id);
  }

  /** Creates or replaces the timer with that name. */
  @Put(':name')
  async save(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(saveTimerSchema)) body: SaveTimer,
  ): Promise<Timer> {
    const timer = await runUseCase(() => this.services.timers.addTimer(channel.id, name, body.intervalMinutes, body.action, body.description));
    await this.changes.timersChanged(channel.id);
    return timer;
  }

  @Delete(':name')
  @HttpCode(204)
  async remove(@CurrentChannel() channel: PanelChannel, @Param('name') name: string): Promise<void> {
    await runUseCase(() => this.services.timers.removeTimer(channel.id, name));
    await this.changes.timersChanged(channel.id);
  }
}
