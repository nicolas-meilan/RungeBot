import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, Headers, HttpCode, Inject, Param, Post, Put, Req, UseGuards,
} from '@nestjs/common';
import {
  overlayPreviewSchema, overlayTriggerInputSchema, overlayTriggerKey, overlayTriggerRemovalSchema, overlaySettingsSchema,
  type OverlayAsset as OverlayAssetAnswer, type OverlayCatalogItem, type OverlayConnections, type OverlayElement as OverlayElementAnswer,
  type OverlayPreview, type OverlaySettings, type OverlayTrigger as OverlayTriggerAnswer, type OverlayTriggerRef,
} from '@runge-bot/contracts/overlay';
import { getBuiltinCommands } from '@runge-bot/core/configuration/builtinCommands';
import { getChatCommandArgumentNames } from '@runge-bot/core/services/chatCommandExecutor';
import { endpointResponsePaths } from '@runge-bot/core/useCases/overlay';
import { TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE, POWER_UP_CLAIM_EVENT_KEY } from '@runge-bot/core/configuration/chatEvents';
import {
  MAX_OVERLAY_FILE_BYTES, OverlayAssetInUseError, OverlayError, type OverlayAsset, type OverlayElement, type OverlayTrigger,
} from '@runge-bot/core/domain/overlay';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import type { OverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import { BotEventsServer } from '../../../services/botEvents';
import { OVERLAY_ASSETS, REPOSITORIES, SERVICES } from '../../tokens';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { readRequestBody, type ApiRequest } from '../requests';
import { runUseCase, ZodBody } from './validation';

/** The public URL of a file: random, so only who has the overlay config can find it. */
export const overlayAssetUrl = (storageKey: string): string => `/overlay-assets/${storageKey}`;

export const toAssetAnswer = ({ id, originalName, mediaType, sizeBytes, storageKey }: OverlayAsset): OverlayAssetAnswer => ({
  id, originalName, mediaType, sizeBytes, url: overlayAssetUrl(storageKey),
});

const toElementAnswer = ({ asset, ...element }: OverlayElement): OverlayElementAnswer => ({
  ...element,
  ...(asset ? { asset: toAssetAnswer(asset) } : {}),
});

const referenceOf = (trigger: OverlayTrigger): OverlayTriggerRef => {
  switch (trigger.sourceType) {
  case 'command': return { sourceType: 'command', commandId: trigger.commandId };
  case 'builtin': return { sourceType: 'builtin', command: trigger.command };
  default: return { sourceType: trigger.sourceType, eventKey: trigger.eventKey };
  }
};

/** A stored trigger as the panel and the overlay page read it. */
export const toTriggerAnswer = (trigger: OverlayTrigger): OverlayTriggerAnswer => {
  const reference = referenceOf(trigger);
  return { key: overlayTriggerKey(reference), trigger: reference, enabled: trigger.enabled, cooldownSeconds: trigger.cooldownSeconds, queued: trigger.queued, elements: trigger.elements.map(toElementAnswer) };
};

const runOverlayUseCase = <T>(work: () => Promise<T>): Promise<T> => runUseCase(async () => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof OverlayAssetInUseError) throw new ConflictException(error.message);
    if (error instanceof OverlayError) throw new BadRequestException(error.message);
    throw error;
  }
});

/** The overlay editor of the panel: canvas, triggers with their elements, and the file library. Broadcaster only. */
@Controller('api/channels/:channelId/overlay')
@UseGuards(PanelGuard)
@BroadcasterOnly()
export class OverlayPanelController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(SERVICES) private readonly services: Services,
    @Inject(BotEventsServer) private readonly overlays: BotEventsServer,
    @Inject(OVERLAY_ASSETS) private readonly library: OverlayAssetLibrary,
  ) {}

  @Get('settings')
  settings(@CurrentChannel() channel: PanelChannel): Promise<OverlaySettings> {
    return runOverlayUseCase(() => this.services.overlay.getSettings(channel.databaseId));
  }

  @Put('settings')
  async saveSettings(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(overlaySettingsSchema)) body: OverlaySettings,
  ): Promise<OverlaySettings> {
    const saved = await runOverlayUseCase(() => this.services.overlay.saveSettings(channel.databaseId, body));
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
    return saved;
  }

  @Get('connections')
  async connections(@CurrentChannel() channel: PanelChannel): Promise<OverlayConnections> {
    const { separateSource } = await this.services.music.getSettings(channel.databaseId);
    const { alerts, music } = this.overlays.getConnections(channel.databaseId);
    const used = alerts || music || await this.repos.channels.hasUsedOverlay(channel.databaseId);
    return { alerts, music: separateSource ? music : null, used };
  }

  /** A one-off editor preview; PanelGuard requires the panel session cookie and broadcaster access. */
  @Post('preview')
  @HttpCode(204)
  async preview(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(overlayPreviewSchema)) body: OverlayPreview,
  ): Promise<void> {
    await this.overlays.sendPreview(channel.databaseId, body);
  }

  /** Every trigger the channel can use (its commands, the built-ins, Twitch events, and its rewards), with what is saved. */
  @Get('catalog')
  async catalog(@CurrentChannel() channel: PanelChannel): Promise<OverlayCatalogItem[]> {
    const saved = new Map((await this.services.overlay.listTriggers(channel.databaseId)).map((trigger) => {
      const answer = toTriggerAnswer(trigger);
      return [answer.key, answer];
    }));
    const items: Array<Omit<OverlayCatalogItem, 'key' | 'configured'>> = [];
    for (const command of this.repos.chatCommands.getChatCommands(channel.databaseId, { includeSubcommands: true })) {
      const aliases = command.aliases.map((alias) => `!${alias}`);
      items.push({
        trigger: { sourceType: 'command', commandId: command.id },
        label: aliases.join(', '),
        aliases,
        ...(command.description ? { description: command.description } : {}),
        isSubcommand: command.isSubcommand,
        arguments: getChatCommandArgumentNames(command.definition),
        endpointFields: endpointResponsePaths(command, (alias) => this.repos.chatCommands.getChatCommand(channel.databaseId, alias)),
      });
    }
    for (const builtin of getBuiltinCommands()) {
      items.push({ trigger: { sourceType: 'builtin', command: builtin.slice(1) }, label: builtin, aliases: [builtin] });
    }
    for (const [subscription, eventKey] of Object.entries(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE)) {
      items.push({ trigger: { sourceType: 'eventsub', eventKey }, label: eventKey, description: subscription });
    }
    items.push({ trigger: { sourceType: 'eventsub', eventKey: POWER_UP_CLAIM_EVENT_KEY }, label: POWER_UP_CLAIM_EVENT_KEY });
    const rewards = new Set<string>();
    for (const event of await this.repos.chatEvents.getChatEvents(channel.databaseId)) {
      if (event.sourceType === 'powerup') rewards.add(event.eventKey);
    }
    for (const trigger of saved.values()) {
      if (trigger.trigger.sourceType === 'powerup') rewards.add(trigger.trigger.eventKey);
    }
    for (const eventKey of [...rewards].sort()) items.push({ trigger: { sourceType: 'powerup', eventKey }, label: eventKey });

    return items.map((item) => {
      const key = overlayTriggerKey(item.trigger);
      const configured = saved.get(key);
      return {
        key,
        ...item,
        ...(configured ? { configured: { enabled: configured.enabled, cooldownSeconds: configured.cooldownSeconds, queued: configured.queued, elements: configured.elements } } : {}),
      };
    });
  }

  @Put('triggers')
  async saveTrigger(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(overlayTriggerInputSchema)) body: { trigger: OverlayTriggerRef; enabled: boolean; cooldownSeconds: number; queued: boolean; elements: unknown[] },
  ): Promise<OverlayTriggerAnswer> {
    const saved = await runOverlayUseCase(() => this.services.overlay.saveTrigger(channel.databaseId, body.trigger, body.enabled, body.elements, body.cooldownSeconds, body.queued));
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
    return toTriggerAnswer(saved);
  }

  @Post('triggers/remove')
  @HttpCode(204)
  async removeTrigger(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(overlayTriggerRemovalSchema)) body: { trigger: OverlayTriggerRef },
  ): Promise<void> {
    await runOverlayUseCase(() => this.services.overlay.removeTrigger(channel.databaseId, body.trigger));
    this.overlays.sendOverlayConfigChanged(channel.databaseId);
  }

  @Get('assets')
  async listAssets(@CurrentChannel() channel: PanelChannel): Promise<OverlayAssetAnswer[]> {
    return (await this.repos.overlay.listAssets(channel.databaseId)).map(toAssetAnswer);
  }

  /** The file as the body; `X-File-Name` names it and `X-File-Type` settles audio-only MP4 or WebM. */
  @Post('assets')
  @HttpCode(201)
  async uploadAsset(
    @CurrentChannel() channel: PanelChannel,
    @Req() request: ApiRequest,
    @Headers('x-file-name') encodedName: string | undefined,
    @Headers('x-file-type') declaredType: string | undefined,
  ): Promise<OverlayAssetAnswer> {
    const bytes = await readRequestBody(request, MAX_OVERLAY_FILE_BYTES);
    let name: string | undefined;
    try {
      name = encodedName === undefined ? undefined : decodeURIComponent(encodedName);
    } catch {
      name = undefined;
    }
    const asset = await runOverlayUseCase(() => this.library.add(channel.databaseId, { bytes, name, hint: declaredType || name }));
    return toAssetAnswer(asset);
  }

  @Delete('assets/:assetId')
  @HttpCode(204)
  async deleteAsset(@CurrentChannel() channel: PanelChannel, @Param('assetId') rawId: string): Promise<void> {
    const assetId = Number(rawId);
    if (!Number.isSafeInteger(assetId) || assetId < 1) throw new BadRequestException('Invalid overlay file ID.');
    await runOverlayUseCase(() => this.library.remove(channel.databaseId, assetId));
  }
}
