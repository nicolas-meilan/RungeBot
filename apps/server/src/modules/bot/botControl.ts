/**
 * What the rest of the server can ask the bot to do. In memory while both run in one process
 * (`all`); with separate processes it goes through a bus.
 */
export interface BotControl {
  /** Starts (or restarts) a channel that became ready, without restarting the bot. */
  startChannel: (channelId: number) => Promise<void>;
}
