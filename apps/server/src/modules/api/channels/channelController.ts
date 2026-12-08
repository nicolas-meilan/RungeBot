import {
  Body, Controller, Get, Headers, HttpCode, Inject, NotFoundException, Param, Post, UseGuards,
} from '@nestjs/common';
import { Import, importSchema, Overlay } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { ExportedData, ImportSummary } from '@runge-bot/core/domain/dataTransfer';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import { BotEventsServer } from '../../../services/botEvents';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { ChannelChanges } from '../channelChanges';
import { getOverlayPageUrlFor } from '../overlayPage';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

/** A channel as a whole: its overlay URL and its data as an export file. Broadcaster only. */
@Controller('api/channels/:channelId')
@UseGuards(PanelGuard)
@BroadcasterOnly()
export class ChannelController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
    @Inject(BotEventsServer) private readonly overlays: BotEventsServer,
    @Inject(ChannelChanges) private readonly changes: ChannelChanges,
  ) {}

  @Get('overlay')
  async overlay(@CurrentChannel() channel: PanelChannel, @Headers('host') host: string | undefined): Promise<Overlay> {
    return { url: getOverlayPageUrlFor((await this.services.channels.getOverlayToken(channel.databaseId))!, host) };
  }

  /** Replaces the overlay token: the overlays with the old one disconnect right away. */
  @Post('overlay/token')
  @HttpCode(200)
  async regenerateOverlayToken(@CurrentChannel() channel: PanelChannel, @Headers('host') host: string | undefined): Promise<Overlay> {
    const token = await this.services.channels.regenerateOverlayToken(channel.databaseId);
    this.overlays.disconnectChannel(channel.databaseId);
    return { url: getOverlayPageUrlFor(token, host) };
  }

  @Get('export')
  export(@CurrentChannel() channel: PanelChannel): Promise<ExportedData> {
    return this.services.channels.exportData(channel.databaseId);
  }

  @Get('export/commands/:alias')
  async exportCommand(@CurrentChannel() channel: PanelChannel, @Param('alias') alias: string): Promise<ExportedData> {
    const data = await this.services.channels.exportCommandData(channel.databaseId, alias);
    if (!data) throw new NotFoundException(`Command !${alias} was not found.`);
    return data;
  }

  /** Without force, adds only what is missing; with force, replaces the channel data with the file. */
  @Post('import')
  @HttpCode(200)
  async import(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(importSchema)) body: Import): Promise<ImportSummary> {
    const data = await runUseCase(() => this.services.channels.parseExportedData(body.data), { validation: true });
    const summary = await runUseCase(() => this.services.channels.importData(
      channel.databaseId,
      data,
      body.force ?? false,
      body.replaceCommands ?? false,
    ));
    // The import writes past the caches of the commands and the settings: load them again for the bot.
    await this.repos.chatCommands.refreshChatCommandCache();
    await this.repos.channelSettings.refreshChannelSettings();
    await this.changes.timersChanged(channel.databaseId);
    return summary;
  }
}
