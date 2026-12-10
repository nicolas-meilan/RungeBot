import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Services } from '@runge-bot/core/useCases/index';
import type { BotControl } from '../bot/botControl';
import { BOT_CONTROL, SERVICES } from '../tokens';

/** A channel's panel use is stored at most this often (the inactivity counts in days). */
export const ACTIVITY_RECORD_MS = 60 * 60 * 1000;

/**
 * Records that the panel managed a channel (any request of its broadcaster or a panel moderator), so the
 * bot does not pause it for inactivity. A channel paused for inactivity runs again; a manual pause stays.
 */
@Injectable()
export class ChannelActivity {
  private readonly recordedAt = new Map<number, number>();

  constructor(
    @Inject(SERVICES) private readonly services: Services,
    @Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined,
  ) {}

  async record(channelId: number, now = Date.now()): Promise<void> {
    const last = this.recordedAt.get(channelId);
    if (last !== undefined && now - last < ACTIVITY_RECORD_MS) return;
    this.recordedAt.set(channelId, now);
    const { pause } = await this.services.channels.getState(channelId);
    if (pause?.reason !== 'inactive') {
      await this.services.channels.recordActivity(channelId, now);
      return;
    }
    if (this.bot) await this.bot.resumeChannel(channelId);
    else await this.services.channels.resume(channelId, now);
  }
}
