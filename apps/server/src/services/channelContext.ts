import {
  AccessTokens, ChannelContext, ChannelOverlay, ChannelOverlays, ChannelTimers, TwitchAccount,
} from '@runge-bot/core/domain/channel';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { AccountTokenStore, createAccountTokenStore } from '@runge-bot/twitch/auth';
import { createAxiosHttpClient } from './httpClient';
import { createServices, type ChannelChangeListener } from '@runge-bot/core/useCases/index';
import { getAppConfig } from '@runge-bot/config/appConfig';

/** Timers of a channel without a running runtime: nothing to reschedule, the runtime loads them when it starts. */
export const IDLE_CHANNEL_TIMERS: ChannelTimers = { reload: async () => undefined };

/** Overlay of a channel without an overlay server: events go nowhere. */
export const IDLE_CHANNEL_OVERLAY: ChannelOverlay = { commandExecuted: async () => undefined };

const NO_OVERLAYS: ChannelOverlays = { forChannel: () => IDLE_CHANNEL_OVERLAY };

/** Access tokens from the process' token store, refreshed with Twitch when needed. */
export const createAccessTokens = (tokens: AccountTokenStore): AccessTokens => ({
  get: async (account) => (await tokens.get(account))?.access_token,
});

const toAccount = ({ twitchId, twitchUsername }: TwitchAccount): TwitchAccount => ({ twitchId, twitchUsername });

/**
 * Builds the context of every channel the bot can run (a bot assigned, and tokens stored for the
 * broadcaster and the bot), from the database. Each context has its own stream state, offline until
 * it is checked, and the overlay that overlays gives it. Every context reads tokens through `tokens`,
 * and its services call `onChange` after every write (the chat's built-ins, expired list items).
 */
export const loadReadyChannelContexts = async (
  repos: Repositories,
  overlays: ChannelOverlays = NO_OVERLAYS,
  tokens: AccountTokenStore = createAccountTokenStore(repos),
  onChange?: ChannelChangeListener,
): Promise<ChannelContext[]> => {
  const accessTokens = createAccessTokens(tokens);
  const http = createAxiosHttpClient();
  const services = createServices(repos, { onChange });
  const twitchClientId = getAppConfig().twitch.clientId;
  return (await repos.channels.getReadyChannels()).map(({ broadcaster, bot }) => ({
    id: broadcaster.id,
    name: broadcaster.twitchUsername,
    broadcaster: toAccount(broadcaster),
    bot: toAccount(bot),
    twitchClientId,
    stream: { isOnline: false },
    repos,
    services,
    accessTokens,
    http,
    timers: IDLE_CHANNEL_TIMERS,
    overlay: overlays.forChannel(broadcaster.id),
    commandCooldowns: new Map(),
  }));
};
