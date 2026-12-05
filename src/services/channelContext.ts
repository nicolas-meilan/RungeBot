import { ChannelContext, ChannelTimers, TwitchAccount } from '../domain/channel';
import type { Repositories } from '../db/repositories';

/** Timers of a channel without a running runtime: nothing to reschedule, the runtime loads them when it starts. */
export const IDLE_CHANNEL_TIMERS: ChannelTimers = { reload: async () => undefined };

const toAccount = ({ twitchId, twitchUsername }: TwitchAccount): TwitchAccount => ({ twitchId, twitchUsername });

/**
 * Builds the context of every channel the bot can run (a bot assigned, and tokens stored for the
 * broadcaster and the bot), from the database. Each context has its own stream state, offline until
 * it is checked.
 */
export const loadReadyChannelContexts = async (repos: Repositories): Promise<ChannelContext[]> => (
  (await repos.channels.getReadyChannels()).map(({ broadcaster, bot }) => ({
    name: broadcaster.twitchUsername,
    broadcaster: toAccount(broadcaster),
    bot: toAccount(bot),
    stream: { isOnline: false },
    repos,
    timers: IDLE_CHANNEL_TIMERS,
  }))
);
