import {
  AccessTokens, ChannelContext, ChannelOverlay, ChannelOverlays, ChannelTimers, TwitchAccount,
} from '@runge-bot/core/domain/channel';
import type { MusicUsageListener } from '@runge-bot/core/domain/music';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { AccountTokenStore, createAccountTokenStore } from '@runge-bot/twitch/auth';
import { createChatters } from '@runge-bot/twitch/chatters';
import { createChannelDiscord } from './discord';
import { createAxiosHttpClient } from './httpClient';
import { createServices, type ChannelChangeListener } from '@runge-bot/core/useCases/index';
import { getAppConfig } from '@runge-bot/config/appConfig';
import logger from '@runge-bot/core/utils/logger';

/** Timers of a channel without a running runtime: nothing to reschedule, the runtime loads them when it starts. */
export const IDLE_CHANNEL_TIMERS: ChannelTimers = { reload: async () => undefined };

/** Overlay of a channel without an overlay server: events go nowhere. */
export const IDLE_CHANNEL_OVERLAY: ChannelOverlay = { commandExecuted: async () => undefined };

const NO_OVERLAYS: ChannelOverlays = { forChannel: () => IDLE_CHANNEL_OVERLAY };

/** Access tokens from the process' token store, refreshed with Twitch when needed. */
export const createAccessTokens = (tokens: AccountTokenStore): AccessTokens => ({
  get: async (account) => (await tokens.get(account))?.access_token,
});

/** Shorter values are too common to be told apart from ordinary text. */
const MIN_SECRET_LENGTH = 8;
const REDACTED = '[redacted]';

/** Every string of a value (keys too) with the secrets replaced. */
const redactValue = (value: unknown, secrets: string[], depth = 0): unknown => {
  if (typeof value === 'string') return secrets.reduce((text, secret) => text.split(secret).join(REDACTED), value);
  if (!value || typeof value !== 'object' || depth > 32) return value;
  if (Array.isArray(value)) return value.map((child) => redactValue(child, secrets, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([name, child]) => [
    redactValue(name, secrets, depth + 1) as string,
    redactValue(child, secrets, depth + 1),
  ]));
};

/**
 * The values no overlay (nor the panel's command feed) may receive: the tokens of the channel's
 * accounts, its user variables, and the deploy's secrets. Longest first, so none is cut by a shorter one.
 */
const channelSecrets = async (repos: Repositories, channelId: number, accounts: TwitchAccount[]): Promise<string[]> => {
  const { encryptionKey, twitch } = getAppConfig();
  // The stored tokens: the store keeps them current, and reading them asks nothing of Twitch.
  const accountTokens = await Promise.all(accounts.map(({ twitchId }) => repos.tokens.loadAccountTokens(twitchId)));
  const names = await repos.userVariables.getUserVariableNames(channelId);
  const variables = await Promise.all(names.map((name) => repos.userVariables.getUserVariableValue(channelId, name)));
  return [...new Set([
    encryptionKey,
    twitch.clientSecret,
    ...accountTokens.flatMap((pair) => (pair ? [pair.access_token, pair.refresh_token] : [])),
    ...variables,
  ].filter((secret): secret is string => typeof secret === 'string' && secret.length >= MIN_SECRET_LENGTH))]
    .sort((a, b) => b.length - a.length);
};

/**
 * The overlay of a channel with its secrets taken out of every event, whatever brought them (an
 * endpoint that echoes a header, a response that prints one). Without the secrets, nothing is sent.
 */
export const withoutSecrets = (overlay: ChannelOverlay, secrets: () => Promise<string[]>): ChannelOverlay => ({
  commandExecuted: async (event) => {
    let values: string[];
    try {
      values = await secrets();
    } catch (error) {
      logger.error('Could not load the channel secrets; overlay event not sent:', error instanceof Error ? error.message : error);
      return;
    }
    const { overlayTriggers, ...rest } = event;
    await overlay.commandExecuted({ ...(redactValue(rest, values) as typeof rest), overlayTriggers });
  },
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
  onMusicUsage?: MusicUsageListener,
): Promise<ChannelContext[]> => {
  const accessTokens = createAccessTokens(tokens);
  const http = createAxiosHttpClient();
  const services = createServices(repos, { onChange, http, onMusicUsage });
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
    chatters: createChatters({ broadcaster: toAccount(broadcaster), bot: toAccount(bot), accessTokens }),
    http,
    timers: IDLE_CHANNEL_TIMERS,
    overlay: overlays === NO_OVERLAYS
      ? IDLE_CHANNEL_OVERLAY
      : withoutSecrets(overlays.forChannel(broadcaster.id), () => channelSecrets(repos, broadcaster.id, [broadcaster, bot])),
    discord: createChannelDiscord(repos, broadcaster.id),
    commandCooldowns: new Map(),
    musicCooldowns: new Map(),
  }));
};
