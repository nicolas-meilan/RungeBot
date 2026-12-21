import { Body, Controller, Delete, Get, HttpCode, Inject, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Reaction, SaveReaction, saveReactionSchema } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

/** The reactions of a channel: what the bot does when someone writes a phrase. Changes apply at once. */
@Controller('api/channels/:channelId/reactions')
@UseGuards(PanelGuard)
export class ReactionsController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
  ) {}

  @Get()
  list(@CurrentChannel() channel: PanelChannel): Promise<Reaction[]> {
    return this.repos.chatReactions.getChatReactions(channel.databaseId);
  }

  @Post()
  add(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(saveReactionSchema)) body: SaveReaction): Promise<Reaction> {
    return runUseCase(() => this.services.reactions.addReaction(channel.databaseId, body));
  }

  /** Replaces the whole reaction. */
  @Put(':reactionId')
  update(
    @CurrentChannel() channel: PanelChannel,
    @Param('reactionId', ParseIntPipe) reactionId: number,
    @Body(new ZodBody(saveReactionSchema)) body: SaveReaction,
  ): Promise<Reaction> {
    return runUseCase(() => this.services.reactions.updateReaction(channel.databaseId, reactionId, body));
  }

  @Delete(':reactionId')
  @HttpCode(204)
  async remove(@CurrentChannel() channel: PanelChannel, @Param('reactionId', ParseIntPipe) reactionId: number): Promise<void> {
    await runUseCase(() => this.services.reactions.removeReaction(channel.databaseId, reactionId));
  }
}
