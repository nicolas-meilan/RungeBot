import { randomUUID } from 'crypto';
import {
  BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Inject, Param, Post, Put, UseGuards,
} from '@nestjs/common';
import {
  overlayEventInputSchema, overlayEventKeySchema, overlaySettingsSchema,
} from '@runge-bot/contracts/overlay';
import type { OverlayEventInput } from '@runge-bot/contracts/overlay';
import { getBuiltinCommands } from '@runge-bot/core/configuration/builtinCommands';
import { POWER_UP_CLAIM_EVENT_KEY, TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE } from '@runge-bot/core/configuration/chatEvents';
import type { OverlayTriggerSource } from '@runge-bot/core/domain/overlay';
import { OverlayStorageLimitError } from '@runge-bot/core/domain/overlay';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import { BotEventsServer } from '../../../services/botEvents';
import { OverlayAssetStore } from '../../../services/overlayAssetStore';
import { REPOSITORIES, SERVICES } from '../../tokens';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_CHANNEL_ASSET_BYTES = 250 * 1024 * 1024;
const MAX_CHANNEL_ASSETS = 500;
const ALLOWED_CONTENT_TYPES = new Set(['text/html', 'text/css', 'text/javascript', 'application/javascript', 'audio/aac', 'audio/mp4']);

const detectContentType = (data: Buffer, declared: string | undefined): string | undefined => {
  const declaredType = (declared ?? '').split(';')[0].trim().toLowerCase();
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (data.subarray(0, 6).toString('ascii') === 'GIF87a' || data.subarray(0, 6).toString('ascii') === 'GIF89a') return 'image/gif';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.subarray(0, 3).toString('ascii') === 'ID3') return 'audio/mpeg';
  if (data.length > 1 && data[0] === 0xff && (data[1] & 0xe0) === 0xe0) return declaredType === 'audio/aac' ? 'audio/aac' : 'audio/mpeg';
  if (data.length >= 12 && data.subarray(0, 4).toString('ascii') === 'RIFF' && data.subarray(8, 12).toString('ascii') === 'WAVE') return 'audio/wav';
  if (data.subarray(0, 4).toString('ascii') === 'OggS') return 'audio/ogg';
  if (data.length >= 8 && data.subarray(4, 8).toString('ascii') === 'ftyp') return declaredType === 'audio/mp4' ? 'audio/mp4' : 'video/mp4';
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return declaredType === 'audio/webm' ? 'audio/webm' : 'video/webm';
  const type = declaredType;
  if (!ALLOWED_CONTENT_TYPES.has(type)) return undefined;
  const text = data.toString('utf8');
  if (text.includes('\u0000') || !Buffer.from(text, 'utf8').equals(data)) return undefined;
  return type === 'application/javascript' ? 'text/javascript' : type;
};

const safeFilename = (raw: string | undefined): string => {
  const decoded = (() => { try { return decodeURIComponent(raw ?? 'asset'); } catch { return 'asset'; } })();
  const basename = decoded.replace(/\\/g, '/').split('/').pop() ?? 'asset';
  const cleaned = basename.split('').filter((character) => {
    const code = character.charCodeAt(0);
    return code >= 32 && code !== 127;
  }).join('').trim().slice(0, 200);
  return cleaned || 'asset';
};

const publicEvent = (event: Awaited<ReturnType<Services['overlay']['listEvents']>>[number]) => ({
  ...event,
  actions: event.actions.map((action) => ({
    ...action,
    assets: action.assets.map(({ storageKey, ...asset }) => ({
      ...asset,
      url: `/overlay-assets/${storageKey}`,
    })),
  })),
});

/** Broadcaster-only management API for the overlay editor in the panel. */
@Controller('api/channels/:channelId/overlay')
@UseGuards(PanelGuard)
@BroadcasterOnly()
export class OverlayPanelController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
    @Inject(BotEventsServer) private readonly overlays: BotEventsServer,
    @Inject(OverlayAssetStore) private readonly assets: OverlayAssetStore,
  ) {}

  @Get('settings')
  settings(@CurrentChannel() channel: PanelChannel): Promise<{ width: number; height: number }> {
    return this.services.overlay.getSettings(channel.databaseId).then(({ width, height }) => ({ width, height }));
  }

  @Put('settings')
  async saveSettings(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(overlaySettingsSchema)) body: { width: number; height: number },
  ): Promise<{ width: number; height: number }> {
    const result = await runUseCase(() => this.services.overlay.saveSettings(channel.databaseId, body.width, body.height), { validation: true });
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
    return { width: result.width, height: result.height };
  }

  /** Full current catalogue: built-ins, channel commands, supported Twitch events, and channel rewards. */
  @Get('catalog')
  async catalog(@CurrentChannel() channel: PanelChannel) {
    const configured = await this.services.overlay.listEvents(channel.databaseId);
    const byKey = new Map(configured.map((event) => [`${event.source}:${event.eventKey}`, event]));
    const triggers = new Map<string, { source: OverlayTriggerSource; eventKey: string; label: string; description?: string }>();
    const add = (source: OverlayTriggerSource, eventKey: string, label: string, description?: string) => {
      const key = `${source}:${eventKey.toLowerCase()}`;
      if (!triggers.has(key)) triggers.set(key, { source, eventKey: eventKey.toLowerCase(), label, ...(description ? { description } : {}) });
    };
    const prefix = this.repos.channelSettings.getChannelSettings(channel.databaseId).commandPrefix;
    for (const command of getBuiltinCommands()) add('command', command.slice(1), `${prefix}${command.slice(1)}`);
    for (const command of this.repos.chatCommands.getChatCommands(channel.databaseId, { includeSubcommands: true })) {
      for (const alias of command.aliases) add('command', alias, `${prefix}${alias}`, command.description);
    }
    for (const [eventName, key] of Object.entries(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE)) add('eventsub', key, eventName);
    add('eventsub', POWER_UP_CLAIM_EVENT_KEY, 'Channel point redemption');
    for (const event of await this.repos.chatEvents.getChatEvents(channel.databaseId)) {
      add(event.sourceType, event.eventKey, event.eventKey, event.description || undefined);
    }
    return [...triggers.values()].sort((a, b) => a.source.localeCompare(b.source) || a.label.localeCompare(b.label)).map((trigger) => {
      const event = byKey.get(`${trigger.source}:${trigger.eventKey}`);
      return {
        ...trigger,
        configured: !!event,
        ...(event ? { enabled: event.enabled, actions: publicEvent(event).actions } : {}),
      };
    });
  }

  @Get('events')
  async events(@CurrentChannel() channel: PanelChannel) {
    return (await this.services.overlay.listEvents(channel.databaseId)).map(publicEvent);
  }

  @Put('events')
  async saveEvent(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(overlayEventInputSchema)) body: OverlayEventInput,
  ) {
    const saved = await runUseCase(() => this.services.overlay.saveEvent(
      channel.databaseId,
      body.source,
      body.eventKey,
      body.enabled,
      body.actions,
    ), { validation: true });
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
    return publicEvent(saved);
  }

  @Post('events/remove')
  @HttpCode(204)
  async removeEvent(@CurrentChannel() channel: PanelChannel, @Body(new ZodBody(overlayEventKeySchema)) body: Pick<OverlayEventInput, 'source' | 'eventKey'>): Promise<void> {
    await this.services.overlay.removeEvent(channel.databaseId, body.source, body.eventKey);
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
  }

  /** Upload raw bytes using Content-Type and X-File-Name headers; the server sniffs binary media types. */
  @Post('assets')
  @HttpCode(201)
  async uploadAsset(
    @CurrentChannel() channel: PanelChannel,
    @Body() body: Buffer,
    @Headers('content-type') declaredType: string | undefined,
    @Headers('x-file-name') filename: string | undefined,
  ) {
    if (!Buffer.isBuffer(body) || body.length < 1 || body.length > MAX_FILE_BYTES) {
      throw new BadRequestException('Overlay files must be between 1 byte and 50 MB.');
    }
    const mediaType = detectContentType(body, declaredType);
    if (!mediaType) throw new BadRequestException('Unsupported or invalid overlay file type.');
    if (mediaType.startsWith('text/') && body.length > 2 * 1024 * 1024) {
      throw new BadRequestException('HTML, CSS, and JavaScript files are limited to 2 MB each.');
    }
    const usage = await this.repos.overlay.getAssetUsage(channel.databaseId);
    if (usage.count >= MAX_CHANNEL_ASSETS || usage.bytes + body.length > MAX_CHANNEL_ASSET_BYTES) {
      throw new BadRequestException('The channel overlay storage quota is full (500 files or 250 MB).');
    }
    const storageKey = randomUUID();
    const name = safeFilename(filename);
    await this.assets.write(channel.databaseId, storageKey, body);
    try {
      const asset = await this.repos.overlay.addAsset(channel.databaseId, {
        storageKey,
        originalName: name,
        mediaType,
        sizeBytes: body.length,
      });
      return { id: asset.id, originalName: asset.originalName, mediaType: asset.mediaType, sizeBytes: asset.sizeBytes, url: `/overlay-assets/${asset.storageKey}` };
    } catch (error) {
      await this.assets.remove(channel.databaseId, storageKey);
      if (error instanceof OverlayStorageLimitError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('assets')
  async listAssets(@CurrentChannel() channel: PanelChannel) {
    const assets = await this.repos.overlay.listAssets(channel.databaseId);
    return assets.map(({ storageKey, ...asset }) => ({ ...asset, url: `/overlay-assets/${storageKey}` }));
  }

  @Delete('assets/:assetId')
  @HttpCode(204)
  async deleteAsset(@CurrentChannel() channel: PanelChannel, @Param('assetId') assetId: string): Promise<void> {
    const id = Number(assetId);
    if (!Number.isSafeInteger(id) || id < 1) throw new BadRequestException('Invalid overlay asset ID.');
    const asset = await this.repos.overlay.removeAsset(channel.databaseId, id);
    if (asset) {
      await this.assets.remove(channel.databaseId, asset.storageKey);
      this.overlays.sendOverlayConfigChanged(channel.databaseId);
    }
  }
}
