import {
  ChannelContext, ChannelOverlay, ChannelOverlays, ChannelTimers, TwitchAccount,
} from '../domain/channel';
import type { Repositories } from '../db/repositories';

/** Timers of a channel without a running runtime: nothing to reschedule, the runtime loads them when it starts. */
export const IDLE_CHANNEL_TIMERS: ChannelTimers = { reload: async () => undefined };

/** Overlay of a channel without an overlay server: events go nowhere. */
export const IDLE_CHANNEL_OVERLAY: ChannelOverlay = { commandExecuted: async () => undefined };

const NO_OVERLAYS: ChannelOverlays = { forChannel: () => IDLE_CHANNEL_OVERLAY };

const toAccount = ({ twitchId, twitchUsername }: TwitchAccount): TwitchAccount => ({ twitchId, twitchUsername });

/**
 * Builds the context of every channel the bot can run (a bot assigned, and tokens stored for the
 * broadcaster and the bot), from the database. Each context has its own stream state, offline until
 * it is checked, and the overlay that overlays gives it.
 */
export const loadReadyChannelContexts = async (
  repos: Repositories,
  overlays: ChannelOverlays = NO_OVERLAYS,
): Promise<ChannelContext[]> => (
  (await repos.channels.getReadyChannels()).map(({ broadcaster, bot }) => ({
    id: broadcaster.id,
    name: broadcaster.twitchUsername,
    broadcaster: toAccount(broadcaster),
    bot: toAccount(bot),
    stream: { isOnline: false },
    repos,
    timers: IDLE_CHANNEL_TIMERS,
    overlay: overlays.forChannel(broadcaster.id),
  }))
);
