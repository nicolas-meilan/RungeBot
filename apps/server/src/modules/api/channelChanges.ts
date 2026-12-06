import { Inject, Injectable, Optional } from '@nestjs/common';
import logger from '@twitch-bot/core/utils/logger';
import type { BotControl } from '../bot/botControl';
import { BOT_CONTROL } from '../tokens';

/** Applies to the running bot what the API changed in a channel. Without the bot (`api` mode), a restart does. */
@Injectable()
export class ChannelChanges {
  constructor(@Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined) {}

  get botRuns(): boolean {
    return !!this.bot;
  }

  /** Reschedules the channel's timers in the bot. */
  async timersChanged(channelId: number): Promise<void> {
    if (!this.bot) {
      logger.warn('The bot does not run in this process: the timers change after it restarts.');
      return;
    }
    await this.bot.reloadTimers(channelId);
  }
}
