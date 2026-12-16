import type { ChannelStatus } from '@runge-bot/contracts/channels';
import type { ChatListItem } from '@runge-bot/core/domain/lists';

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
  runListAction: (channelId: number, kind: 'add' | 'remove', listName: string, item: ChatListItem) => Promise<boolean>;
  getChannelStatus: (channelId: number) => ChannelStatus;
  /** Pauses the channel from the panel and stops it; it stays paused until resumed. */
  pauseChannel: (channelId: number) => Promise<void>;
  /** Ends the channel's pause and starts it if it is ready. */
  resumeChannel: (channelId: number) => Promise<void>;
  /** Stops the channels where the account is the broadcaster or the bot (it disconnected). */
  stopAccountChannels: (twitchId: string) => Promise<void>;
}
