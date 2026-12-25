import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { getAppConfig } from '@runge-bot/config/appConfig';
import {
  AiHelperConfirm, aiHelperConfirmSchema, AiHelperConversation, AiHelperSend, aiHelperSendSchema,
} from '@runge-bot/contracts/aiHelper';
import type { ChannelResource } from '@runge-bot/contracts/events';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { AiHelper, type AiHelperTarget } from '@runge-bot/core/services/aiHelper/aiHelper';
import type { AiHelperPreset } from '@runge-bot/core/services/aiHelper/presets';
import { AiHelperRequestError, type AiHelperKind, type AiHelperMessage } from '@runge-bot/core/services/aiHelper/types';
import type { Services } from '@runge-bot/core/useCases/index';
import { BotEventsServer } from '../../../services/botEvents';
import { EventBus } from '../../../services/eventBus';
import { createAxiosHttpClient } from '../../../services/httpClient';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { ChannelChanges } from '../channelChanges';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { ZodBody } from './validation';

/** The part of the channel each kind of change belongs to, for the open panels. */
const RESOURCES: Record<AiHelperKind, ChannelResource> = {
  command: 'commands', reaction: 'reactions', event: 'events', timer: 'timers', list: 'lists', alert: 'overlay',
};

/** The panel's AI helper: a conversation, in this process' memory, that sets up the channel. Broadcaster only: it spends their AI account. */
@Controller('api/channels/:channelId/ai-helper')
@UseGuards(PanelGuard)
@BroadcasterOnly()
export class AiHelperController {
  private readonly http = createAxiosHttpClient();
  private readonly helper: AiHelper;

  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
    @Inject(ChannelChanges) changes: ChannelChanges,
    @Inject(BotEventsServer) overlays: BotEventsServer,
    @Inject(EventBus) events: EventBus,
  ) {
    this.helper = new AiHelper({
      ai: getAppConfig().ai,
      onChanged: async (channelId, kind) => {
        if (kind === 'timer') await changes.timersChanged(channelId);
        // Removing a command removes its alert too.
        if (kind === 'alert' || kind === 'command') overlays.sendOverlayConfigChanged(channelId);
        events.publish({ type: 'channel.changed', channelId, resource: RESOURCES[kind] });
      },
    });
  }

  @Get()
  conversation(@CurrentChannel() channel: PanelChannel): AiHelperConversation {
    return { messages: this.helper.getMessages(channel.databaseId) };
  }

  @Post('messages')
  @HttpCode(200)
  send(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(aiHelperSendSchema)) body: AiHelperSend): Promise<AiHelperConversation> {
    return this.run(() => this.helper.send(this.target(channel), body.text, body.presets as AiHelperPreset[] | undefined, body.readyMade));
  }

  @Post('confirmations/:id')
  @HttpCode(200)
  confirm(
    @CurrentChannel() channel: PanelChannel,
    @Param('id') id: string,
    @Body(new ZodBody(aiHelperConfirmSchema)) body: AiHelperConfirm,
  ): Promise<AiHelperConversation> {
    return this.run(() => this.helper.confirm(this.target(channel), id, body.accept));
  }

  @Delete()
  clear(@CurrentChannel() channel: PanelChannel): AiHelperConversation {
    this.helper.clear(channel.databaseId);
    return { messages: [] };
  }

  private target(channel: PanelChannel): AiHelperTarget {
    return { id: channel.databaseId, broadcaster: channel.name, repos: this.repos, services: this.services, http: this.http };
  }

  private async run(work: () => Promise<AiHelperMessage[]>): Promise<AiHelperConversation> {
    try {
      return { messages: await work() };
    } catch (error) {
      if (error instanceof AiHelperRequestError) throw new BadRequestException(error.message);
      throw error;
    }
  }
}
