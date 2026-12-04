import type { Repositories } from '../db/repositories';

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

/** Reschedules the stored timers of a channel after they change. The channel runtime provides it. */
export interface ChannelTimers {
  reload: () => Promise<void>;
}

/**
 * One channel the bot serves: who owns it, which bot chats in it, whether it is live, and the
 * repositories that read and write its data. The core receives it explicitly instead of reading
 * process-wide state. Channel settings are read by broadcaster ID
 * (channel.repos.channelSettings.getChannelSettings(channel.broadcaster.twitchId)).
 */
export interface ChannelContext {
  /** Channel login, lowercase and without the leading '#': the channel passed to ChatPort.say. */
  name: string;
  broadcaster: TwitchAccount;
  bot: TwitchAccount;
  stream: StreamState;
  /** Shared by every channel of the process. B1 moves the repository interfaces out of src/db. */
  repos: Repositories;
  /** Set by the channel runtime when it starts; before that, stored timers wait for it. */
  timers: ChannelTimers;
}
