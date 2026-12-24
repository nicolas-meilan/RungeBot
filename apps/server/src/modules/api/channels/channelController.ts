import {
  Controller, Get, Headers, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { eventSourceTypeSchema, EXPORT_ARCHIVE_TYPE, type Overlay } from '@runge-bot/contracts/channels';
import { importChannelExport, MAX_ARCHIVE_BYTES, packChannelArchive, readChannelExport, writeChannelArchive } from '@runge-bot/db/channelArchive';
import type { OverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { ExportedOverlayTriggerRef, ImportSummary } from '@runge-bot/core/domain/dataTransfer';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { ExportRoot } from '@runge-bot/core/useCases/exportTree';
import type { Services } from '@runge-bot/core/useCases/index';
import { BotEventsServer } from '../../../services/botEvents';
import { MusicPlayers } from '../../../services/musicPlayers';
import { OVERLAY_ASSETS, REPOSITORIES, SERVICES } from '../../tokens';
import { ChannelChanges } from '../channelChanges';
import { getOverlayPageUrlFor } from '../overlayPage';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { readRequestBody, type ApiRequest } from '../requests';
import { runUseCase, ZodBody } from './validation';

const sendArchive = (response: Response, name: string, archive: Uint8Array) => {
  response.setHeader('Content-Type', EXPORT_ARCHIVE_TYPE);
  // Header values are ASCII: the panel names the file itself.
  response.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^a-z0-9_.-]+/gi, '_')}"`);
  response.end(Buffer.from(archive));
};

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
    @Inject(MusicPlayers) private readonly players: MusicPlayers,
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
    sendArchive(response, `${channel.name}.zip`, archive);
  }

  /** One command with what it calls, its lists, and the alerts of all of them, as an export archive. */
  @Get('export/commands/:alias')
  async exportCommand(@CurrentChannel() channel: PanelChannel, @Param('alias') alias: string, @Res() response: Response): Promise<void> {
    await this.sendTree(channel, { command: alias }, `Command !${alias} was not found.`, `runge-bot-${alias}.zip`, response);
  }

  /** One reaction with the commands and lists its action uses (and their alerts), as an export archive. */
  @Get('export/reactions/:reactionId')
  async exportReaction(@CurrentChannel() channel: PanelChannel, @Param('reactionId', ParseIntPipe) reactionId: number, @Res() response: Response): Promise<void> {
    const missing = `Reaction ${reactionId} was not found.`;
    const reaction = (await this.repos.chatReactions.getChatReactions(channel.databaseId)).find(({ id }) => id === reactionId);
    if (!reaction) throw new NotFoundException(missing);
    await this.sendTree(channel, { reaction: reaction.phrases[0]! }, missing, `runge-bot-reaction-${reactionId}.zip`, response);
  }

  /** One event with its alert and the commands and lists its action uses, as an export archive. */
  @Get('export/events/:sourceType/:eventKey')
  async exportEvent(
    @CurrentChannel() channel: PanelChannel,
    @Param('sourceType') rawSourceType: string,
    @Param('eventKey') eventKey: string,
    @Res() response: Response,
  ): Promise<void> {
    const sourceType = new ZodBody(eventSourceTypeSchema).transform(rawSourceType);
    await this.sendTree(channel, { event: { sourceType, eventKey } }, `Event ${eventKey} was not found.`, `runge-bot-${eventKey}.zip`, response);
  }

  /** One timer with the commands and lists its action uses (and their alerts), as an export archive. */
  @Get('export/timers/:name')
  async exportTimer(@CurrentChannel() channel: PanelChannel, @Param('name') name: string, @Res() response: Response): Promise<void> {
    await this.sendTree(channel, { timer: name }, `Timer ${name} was not found.`, `runge-bot-${name}.zip`, response);
  }

  /** One list, its items included, with the commands and lists its expiration uses, as an export archive. */
  @Get('export/lists/:name')
  async exportList(@CurrentChannel() channel: PanelChannel, @Param('name') name: string, @Res() response: Response): Promise<void> {
    await this.sendTree(channel, { list: name }, `List ${name} was not found.`, `runge-bot-${name}.zip`, response);
  }

  /**
   * One overlay alert, by its key (`command:12`, `builtin:help`, `eventsub:onfollow`, `powerup:<reward>`),
   * with its files; a command's alert brings its command and what that needs.
   */
  @Get('export/overlay/:triggerKey')
  async exportOverlayTrigger(@CurrentChannel() channel: PanelChannel, @Param('triggerKey') triggerKey: string, @Res() response: Response): Promise<void> {
    const ref = this.exportedTriggerRef(channel.databaseId, triggerKey);
    const missing = `Overlay alert ${triggerKey} was not found.`;
    if (!ref) throw new NotFoundException(missing);
    const name = `runge-bot-overlay-${'command' in ref ? ref.command.replace(/^!/, '') : ref.eventKey}.zip`;
    await this.sendTree(channel, { overlayTrigger: ref }, missing, name, response);
  }

  private async sendTree(channel: PanelChannel, root: ExportRoot, missing: string, name: string, response: Response): Promise<void> {
    const data = await this.services.channels.exportTreeData(channel.databaseId, root);
    if (!data) throw new NotFoundException(missing);
    sendArchive(response, name, await packChannelArchive(this.repos.overlay, this.library, channel.databaseId, data));
  }

  /** A panel trigger key as the export names it: commands by an alias, not by their ID. */
  private exportedTriggerRef(channelId: number, key: string): ExportedOverlayTriggerRef | undefined {
    const match = /^(command|builtin|eventsub|powerup):(.+)$/.exec(key);
    if (!match) return undefined;
    const [, sourceType, value] = match as unknown as [string, ExportedOverlayTriggerRef['sourceType'], string];
    if (sourceType === 'command') {
      const id = Number(value);
      const command = this.repos.chatCommands.getChatCommands(channelId, { includeSubcommands: true }).find((each) => each.id === id);
      return command ? { sourceType, command: `!${command.aliases[0]}` } : undefined;
    }
    if (sourceType === 'builtin') return { sourceType, command: `!${value}` };
    return { sourceType, eventKey: value };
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
    this.repos.chatReactions.refreshChatReactionCache();
    await this.repos.channelSettings.refreshChannelSettings();
    await this.changes.timersChanged(channel.databaseId);
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
    void this.players.sync(channel.databaseId);
    return summary;
  }
}
