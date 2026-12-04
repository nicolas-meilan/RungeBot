/** A Twitch account as the core sees it: the broadcaster of a channel or the bot that chats in it. */
export interface TwitchAccount {
  twitchId: string;
  /** Twitch login, lowercase. */
  twitchUsername: string;
}

/** Live state of a channel's stream, updated by the stream check at startup and by stream.online/offline events. */
export interface StreamState {
  isOnline: boolean;
}

/**
 * One channel the bot serves: who owns it, which bot chats in it, and whether it is live.
 * The core receives it explicitly instead of reading process-wide state. Channel settings are
 * read by broadcaster ID (getChannelSettings(channel.broadcaster.twitchId)).
 */
export interface ChannelContext {
  /** Channel login, lowercase and without the leading '#': the channel passed to ChatPort.say. */
  name: string;
  broadcaster: TwitchAccount;
  bot: TwitchAccount;
  stream: StreamState;
}
