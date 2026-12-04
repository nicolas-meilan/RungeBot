import { ChannelContext, ChannelTimers, TwitchAccount } from '../domain/channel';
import type { Repositories } from '../db/repositories';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

/** Timers of a channel without a running runtime: nothing to reschedule, the runtime loads them when it starts. */
export const IDLE_CHANNEL_TIMERS: ChannelTimers = { reload: async () => undefined };

const toAccount = ({ twitchId, twitchUsername }: TwitchAccount): TwitchAccount => ({ twitchId, twitchUsername });

/**
 * Builds the context of a broadcaster's channel from the database. Both accounts are stored by the
 * OAuth logins, so this runs after them. The stream starts offline until it is checked.
 */
export const loadChannelContext = async (repos: Repositories, broadcasterUsername: string): Promise<ChannelContext> => {
  const username = normalizeTwitchUsername(broadcasterUsername);
  const broadcaster = username ? await repos.users.getUserByUsername(username) : undefined;
  if (!broadcaster) {
    throw new Error(`The broadcaster "${broadcasterUsername}" is not registered. Start the bot with yarn start <twitch-username> to log in.`);
  }
  const bot = await repos.channels.getChannelBot(broadcaster.twitchUsername);
  if (!bot) throw new Error(`The channel "${broadcaster.twitchUsername}" has no bot. Log in with the bot account.`);

  return {
    name: broadcaster.twitchUsername,
    broadcaster: toAccount(broadcaster),
    bot: toAccount(bot),
    stream: { isOnline: false },
    repos,
    timers: IDLE_CHANNEL_TIMERS,
  };
};
