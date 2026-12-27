import {
  BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Inject, NotFoundException, Optional, Param, Post, Put, UseGuards,
} from '@nestjs/common';
import {
  musicCommandInputSchema, musicImportSchema, musicListenInputSchema, musicPlayerActionSchema, musicRequestSchema, musicSettingsChangesSchema, musicShortcutInputSchema, musicProviderKeySchema,
  type MusicCommandInput, type MusicImport, type MusicImportResult, type MusicListen, type MusicListenInput, type MusicPlayerAction, type MusicPlaylist, type MusicQueueItem as MusicQueueItemAnswer, type MusicRequest,
  type MusicSettingsChanges, type MusicShortcutInput, type MusicSong, type MusicState, type MusicProviderKey,
} from '@runge-bot/contracts/music';
import { OVERLAY_KEY_PARAM, OVERLAY_SOURCE_PARAM } from '@runge-bot/contracts/overlay';
import type { UserRole } from '@runge-bot/core/actions/userRoles';
import { isMusicCommandName, isMusicShortcutName } from '@runge-bot/core/configuration/musicCommands';
import {
  isMusicProviderId, MUSIC_PROVIDER_IDS, MusicError, type MusicPlaylistItem, type MusicProviderId, type MusicQueueItem, type MusicSettings,
} from '@runge-bot/core/domain/music';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import type { BotControl } from '../../bot/botControl';
import { BotEventsServer } from '../../../services/botEvents';
import { MusicPlayers } from '../../../services/musicPlayers';
import type { UsageStats } from '../../../services/usageStats';
import { BOT_CONTROL, REPOSITORIES, SERVICES, USAGE_STATS } from '../../tokens';
import { getOverlayPageUrlFor } from '../overlayPage';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { BroadcasterOnly, CurrentChannel, CurrentSession, PanelGuard } from '../panelGuard';
import type { PanelSession } from '../panelSessions';
import { runUseCase, ZodBody } from './validation';

const toSong = ({ id, provider, trackId, title, artist }: MusicPlaylistItem): MusicSong => ({ id, provider, trackId, title, artist });
const toQueueItem = (item: MusicQueueItem): MusicQueueItemAnswer => ({ ...toSong(item), requestedBy: item.requester?.name ?? null });

const parseItemId = (raw: string): number => {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestException('Invalid song ID.');
  return id;
};

const parseProvider = (raw: string): MusicProviderId => {
  if (!isMusicProviderId(raw)) throw new NotFoundException('That music provider does not exist.');
  return raw;
};

/** Song requests. The panel's moderators handle the player, the queue, and the playlist; the rest is the broadcaster's. */
@Controller('api/channels/:channelId/music')
@UseGuards(PanelGuard)
export class MusicController {
  constructor(
    @Inject(SERVICES) private readonly services: Services,
    @Inject(MusicPlayers) private readonly players: MusicPlayers,
    @Inject(BotEventsServer) private readonly overlays: BotEventsServer,
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(USAGE_STATS) private readonly usage: UsageStats,
    @Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined,
  ) {}

  @Get()
  async state(@CurrentChannel() { databaseId }: PanelChannel): Promise<MusicState> {
    const { music } = this.services;
    const [settings, commands, shortcuts, providers, queue, hasPrevious] = await Promise.all([
      music.getSettings(databaseId), music.getCommands(databaseId), music.getShortcuts(databaseId),
      Promise.all(MUSIC_PROVIDER_IDS.map(async (id) => ({ id, hasKey: await music.hasProviderKey(databaseId, id) }))),
      music.getQueue(databaseId),
      music.hasPrevious(databaseId),
    ]);
    return {
      settings: settings as MusicState['settings'],
      commands: commands.map(({ name, enabled, allowedRoles }) => ({ name, enabled, allowedRoles: [...allowedRoles] })),
      shortcuts,
      nameTaken: music.isNameTaken(databaseId),
      providers,
      queue: queue.map(toQueueItem),
      hasPrevious,
      playerConnected: this.players.isConnected(databaseId),
      overlayConnected: this.overlays.getConnections(databaseId).alerts,
      listening: this.players.isListening(databaseId),
    };
  }

  /** The broadcaster's only: it takes the music out of the stream. */
  @Put('listen')
  @BroadcasterOnly()
  async listen(
    @CurrentChannel() { databaseId }: PanelChannel,
    @Headers('host') host: string | undefined,
    @Body(new ZodBody(musicListenInputSchema)) { on }: MusicListenInput,
  ): Promise<MusicListen> {
    if (!on) {
      this.players.stopListening(databaseId);
      return { url: null };
    }
    const token = await this.repos.channels.getOverlayToken(databaseId);
    return runUseCase(async () => {
      if (this.bot?.getChannelStatus(databaseId).online) throw new MusicError('You are live: the music plays in your stream.');
      if (!token) throw new MusicError('The channel has no overlay.');
      const query = new URLSearchParams({ [OVERLAY_SOURCE_PARAM]: 'panel', [OVERLAY_KEY_PARAM]: this.players.listen(databaseId) });
      this.usage.count(databaseId, 'music_listens');
      return { url: `${getOverlayPageUrlFor(token, host)}?${query}` };
    });
  }

  @Put('settings')
  @BroadcasterOnly()
  @HttpCode(204)
  async saveSettings(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(musicSettingsChangesSchema)) body: MusicSettingsChanges,
  ): Promise<void> {
    await runUseCase(() => this.services.music.saveSettings(channel.databaseId, body as Partial<MusicSettings>));
  }

  @Put('commands/:name')
  @BroadcasterOnly()
  @HttpCode(204)
  async saveCommand(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(musicCommandInputSchema)) { enabled, allowedRoles }: MusicCommandInput,
  ): Promise<void> {
    if (!isMusicCommandName(name)) throw new NotFoundException('That music command does not exist.');
    await runUseCase(() => this.services.music.saveCommand(channel.databaseId, name, { enabled, allowedRoles: allowedRoles as UserRole[] }));
  }

  @Put('shortcuts/:name')
  @BroadcasterOnly()
  @HttpCode(204)
  async saveShortcut(
    @CurrentChannel() channel: PanelChannel,
    @Param('name') name: string,
    @Body(new ZodBody(musicShortcutInputSchema)) { enabled }: MusicShortcutInput,
  ): Promise<void> {
    if (!isMusicShortcutName(name)) throw new NotFoundException('That music command does not exist.');
    await runUseCase(() => this.services.music.saveShortcut(channel.databaseId, name, enabled));
  }

  @Put('providers/:provider/key')
  @BroadcasterOnly()
  @HttpCode(204)
  async saveProviderKey(
    @CurrentChannel() channel: PanelChannel,
    @Param('provider') provider: string,
    @Body(new ZodBody(musicProviderKeySchema)) { key }: MusicProviderKey,
  ): Promise<void> {
    await runUseCase(() => this.services.music.setProviderKey(channel.databaseId, parseProvider(provider), key));
  }

  @Delete('providers/:provider/key')
  @BroadcasterOnly()
  @HttpCode(204)
  async removeProviderKey(@CurrentChannel() channel: PanelChannel, @Param('provider') provider: string): Promise<void> {
    await this.services.music.setProviderKey(channel.databaseId, parseProvider(provider), null);
  }

  @Post('player')
  @HttpCode(204)
  async control(@CurrentChannel() { databaseId }: PanelChannel, @Body(new ZodBody(musicPlayerActionSchema)) body: MusicPlayerAction): Promise<void> {
    const { music } = this.services;
    await runUseCase(async () => {
      if (body.action === 'skip') await music.skip(databaseId);
      else if (body.action === 'previous') await music.previous(databaseId);
      else if (body.action === 'volume') await music.saveSettings(databaseId, { volume: body.volume });
      else await music.saveSettings(databaseId, { paused: body.action === 'pause' });
    });
  }

  @Post('queue')
  async addToQueue(
    @CurrentChannel() channel: PanelChannel,
    @CurrentSession() session: PanelSession,
    @Body(new ZodBody(musicRequestSchema)) { song }: MusicRequest,
  ): Promise<MusicQueueItemAnswer> {
    const { item } = await runUseCase(() => this.services.music.request(
      channel.databaseId, song, { twitchId: session.twitchId, name: session.login }, { limit: 'none' },
    ));
    return toQueueItem(item);
  }

  @Delete('queue')
  @HttpCode(204)
  async clearQueue(@CurrentChannel() channel: PanelChannel): Promise<void> {
    await this.services.music.clearQueue(channel.databaseId);
  }

  @Delete('queue/:itemId')
  @HttpCode(204)
  async removeFromQueue(@CurrentChannel() channel: PanelChannel, @Param('itemId') itemId: string): Promise<void> {
    await runUseCase(() => this.services.music.remove(channel.databaseId, parseItemId(itemId)));
  }

  @Post('queue/:itemId/promote')
  @HttpCode(204)
  async promote(@CurrentChannel() channel: PanelChannel, @Param('itemId') itemId: string): Promise<void> {
    await runUseCase(() => this.services.music.promote(channel.databaseId, parseItemId(itemId)));
  }

  @Get('playlist')
  async playlist(@CurrentChannel() channel: PanelChannel): Promise<MusicPlaylist> {
    return (await this.services.music.getPlaylist(channel.databaseId)).map(toSong);
  }

  @Post('playlist')
  async addToPlaylist(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(musicRequestSchema)) { song }: MusicRequest): Promise<MusicSong> {
    return toSong(await runUseCase(() => this.services.music.addToPlaylist(channel.databaseId, song)));
  }

  @Post('playlist/import')
  @HttpCode(200)
  importPlaylist(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(musicImportSchema)) songs: MusicImport,
  ): Promise<MusicImportResult> {
    const { music } = this.services;
    if ('spotifyPlaylistId' in songs) return runUseCase(() => music.importSpotifyPlaylist(channel.databaseId, songs.spotifyPlaylistId));
    return runUseCase(async () => music.importPlaylist(
      channel.databaseId, songs.provider, 'trackIds' in songs ? songs.trackIds : await music.readPlaylist(channel.databaseId, songs.provider, songs.playlistId),
    ));
  }

  @Post('playlist/:itemId/play')
  @HttpCode(204)
  async playFromPlaylist(@CurrentChannel() channel: PanelChannel, @Param('itemId') itemId: string): Promise<void> {
    await runUseCase(() => this.services.music.playFromPlaylist(channel.databaseId, parseItemId(itemId)));
  }

  @Delete('playlist')
  @HttpCode(204)
  async clearPlaylist(@CurrentChannel() channel: PanelChannel): Promise<void> {
    await this.services.music.clearPlaylist(channel.databaseId);
  }

  @Delete('playlist/:itemId')
  @HttpCode(204)
  async removeFromPlaylist(@CurrentChannel() channel: PanelChannel, @Param('itemId') itemId: string): Promise<void> {
    await runUseCase(() => this.services.music.removeFromPlaylist(channel.databaseId, parseItemId(itemId)));
  }
}
