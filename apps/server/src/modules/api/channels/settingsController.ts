import { Body, Controller, Delete, Get, Inject, Param, Put, UseGuards } from '@nestjs/common';
import { Settings, SetSetting, setSettingSchema } from '@twitch-bot/contracts/channels';
import type { PanelChannel } from '@twitch-bot/contracts/session';
import { normalizeChannelSetting, parseChannelSettingKey } from '@twitch-bot/core/useCases/channelSettings';
import type { Services } from '@twitch-bot/core/useCases/index';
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
  get(@CurrentChannel() channel: PanelChannel): Settings {
    return {
      settings: this.services.channelSettings.getSettings(channel.id),
      stored: this.services.channelSettings.getStoredSettings(channel.id),
    };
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
      return this.services.channelSettings.updateSetting(channel.id, key, normalizeChannelSetting(key, body.value));
    }, { validation: true });
    return this.get(channel);
  }

  /** Puts a setting back to its default and returns every setting. */
  @Delete(':key')
  async reset(@CurrentChannel() channel: PanelChannel, @Param('key') rawKey: string): Promise<Settings> {
    await runUseCase(() => this.services.channelSettings.resetSetting(channel.id, rawKey), { validation: true });
    return this.get(channel);
  }
}
