import {
  Controller, Get, Headers, HttpCode, Inject, NotFoundException, Param, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { EXPORT_ARCHIVE_TYPE, type Overlay } from '@runge-bot/contracts/channels';
import { importChannelExport, MAX_ARCHIVE_BYTES, readChannelExport, writeChannelArchive } from '@runge-bot/db/channelArchive';
import type { OverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { ExportedData, ImportSummary } from '@runge-bot/core/domain/dataTransfer';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import { BotEventsServer } from '../../../services/botEvents';
import { OVERLAY_ASSETS, REPOSITORIES, SERVICES } from '../../tokens';
import { ChannelChanges } from '../channelChanges';
import { getOverlayPageUrlFor } from '../overlayPage';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { readRequestBody, type ApiRequest } from '../requests';
import { runUseCase } from './validation';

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
    @Inject(OVERLAY_ASSETS) private readonly library: OverlayAssetLibrary,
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

  /** The export archive: the channel data and its overlay files, as `<broadcaster>.zip`. */
  @Get('export')
  async export(@CurrentChannel() channel: PanelChannel, @Res() response: Response): Promise<void> {
    const { archive } = await writeChannelArchive(this.services.channels, this.repos.overlay, this.library, channel.databaseId);
    response.setHeader('Content-Type', EXPORT_ARCHIVE_TYPE);
    response.setHeader('Content-Disposition', `attachment; filename="${channel.name}.zip"`);
    response.end(Buffer.from(archive));
  }

  @Get('export/commands/:alias')
  async exportCommand(@CurrentChannel() channel: PanelChannel, @Param('alias') alias: string): Promise<ExportedData> {
    const data = await this.services.channels.exportCommandData(channel.databaseId, alias);
    if (!data) throw new NotFoundException(`Command !${alias} was not found.`);
    return data;
  }

  /**
   * Imports an export file sent as the body (the .zip archive, or the .json of older exports).
   * Without flags it adds only what is missing; `force=true` replaces the channel data with the
   * file, and `replaceCommands=true` replaces only the commands with matching aliases.
   */
  @Post('import')
  @HttpCode(200)
  async import(
    @CurrentChannel() channel: PanelChannel,
    @Req() request: ApiRequest,
    @Query('force') force: string | undefined,
    @Query('replaceCommands') replaceCommands: string | undefined,
  ): Promise<ImportSummary> {
    const bytes = await readRequestBody(request, MAX_ARCHIVE_BYTES);
    const summary = await runUseCase(async () => {
      const contents = readChannelExport(bytes, this.services.channels);
      return importChannelExport(
        { channels: this.services.channels, overlay: this.repos.overlay, library: this.library },
        channel.databaseId,
        contents,
        { force: force === 'true', replaceCommands: replaceCommands === 'true' },
      );
    }, { validation: true });
    // The import writes past the caches of the commands and the settings: load them again for the bot.
    await this.repos.chatCommands.refreshChatCommandCache();
    await this.repos.channelSettings.refreshChannelSettings();
    await this.changes.timersChanged(channel.databaseId);
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
    return summary;
  }
}
