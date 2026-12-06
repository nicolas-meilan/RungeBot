import type { ChannelStatus } from '@twitch-bot/contracts/channels';

/**
 * What the rest of the server can ask the bot to do. In memory while both run in one process
 * (`all`); with separate processes it goes through a bus.
 */
export interface BotControl {
  /** Starts (or restarts) a channel that became ready, without restarting the bot. */
  startChannel: (channelId: number) => Promise<void>;
  /** Reschedules the stored timers of a running channel. False when the channel does not run. */
  reloadTimers: (channelId: number) => Promise<boolean>;
  /** The bot says a message in the channel's chat. False when the channel does not run. */
  say: (channelId: number, message: string) => Promise<boolean>;
  getChannelStatus: (channelId: number) => ChannelStatus;
}
