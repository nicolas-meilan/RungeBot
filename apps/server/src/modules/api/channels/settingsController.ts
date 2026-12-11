import { Body, Controller, Delete, Get, Inject, Param, Put, UseGuards } from '@nestjs/common';
import { SetAiApiKey, setAiApiKeySchema, Settings, SetSetting, setSettingSchema } from '@runge-bot/contracts/channels';
import type { AuthorizedPanelChannel as PanelChannel } from '../panelAccess';
import { normalizeChannelSetting, parseChannelSettingKey } from '@runge-bot/core/useCases/channelSettings';
import type { Services } from '@runge-bot/core/useCases/index';
import { SERVICES } from '../../tokens';
import { BroadcasterOnly, CurrentChannel, PanelGuard } from '../panelGuard';
import { runUseCase, ZodBody } from './validation';

/** The settings of a channel. Broadcaster only. */
@Controller('api/channels/:channelId/settings')
@UseGuards(PanelGuard)
@BroadcasterOnly()
export class SettingsController {
  constructor(@Inject(SERVICES) private readonly services: Services) {}

  @Get()
  async get(@CurrentChannel() channel: PanelChannel): Promise<Settings> {
    return {
      settings: this.services.channelSettings.getSettings(channel.databaseId),
      stored: this.services.channelSettings.getStoredSettings(channel.databaseId),
      aiApiKey: await this.services.variables.hasAiApiKey(channel.databaseId),
    };
  }

  /** Saves the AI server's API key (encrypted, never sent back) and returns every setting. */
  @Put('ai-api-key')
  async setAiApiKey(
    @CurrentChannel() channel: PanelChannel,
    @Body(new ZodBody(setAiApiKeySchema)) body: SetAiApiKey,
  ): Promise<Settings> {
    await runUseCase(() => this.services.variables.setAiApiKey(channel.databaseId, body.value), { validation: true });
    return this.get(channel);
  }

  /** Removes the AI server's API key and returns every setting. */
  @Delete('ai-api-key')
  async removeAiApiKey(@CurrentChannel() channel: PanelChannel): Promise<Settings> {
    await this.services.variables.removeAiApiKey(channel.databaseId);
    return this.get(channel);
  }

  /** Changes one setting, with a value of its type, and returns every setting. */
  @Put(':key')
  async set(
    @CurrentChannel() channel: PanelChannel,
    @Param('key') rawKey: string,
    @Body(new ZodBody(setSettingSchema)) body: SetSetting,
  ): Promise<Settings> {
    await runUseCase(() => {
      const key = parseChannelSettingKey(rawKey);
      return this.services.channelSettings.updateSetting(channel.databaseId, key, normalizeChannelSetting(key, body.value));
    }, { validation: true });
    return this.get(channel);
  }

  /** Puts a setting back to its default and returns every setting. */
  @Delete(':key')
  async reset(@CurrentChannel() channel: PanelChannel, @Param('key') rawKey: string): Promise<Settings> {
    await runUseCase(() => this.services.channelSettings.resetSetting(channel.databaseId, rawKey), { validation: true });
    return this.get(channel);
  }
}
