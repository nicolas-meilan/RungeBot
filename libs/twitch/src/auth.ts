import axios from 'axios';
import { BASE_AUTH_URL } from '@twitch-bot/core/configuration/constants';
import type { Tokens, TwitchIdentity } from '@twitch-bot/core/domain/accounts';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import type { TwitchAccount } from '@twitch-bot/core/domain/channel';
import logger from '@twitch-bot/core/utils/logger';
import { getAppConfig } from '@twitch-bot/config/appConfig';

/** What an account does in some channel. Its token needs the scopes of every role it has. */
export type AccountRole = 'broadcaster' | 'bot';

type ValidatedToken = TwitchIdentity & { expires_in: number; scopes?: string[] };

/** The account an access token belongs to and the scopes it grants. */
export type ValidIdentity = TwitchIdentity & { scopes: string[] };

/** Stored tokens that Twitch accepts, with the identity they belong to. */
export type ValidTokens = { tokens: Tokens; identity: ValidIdentity };

const TOKENS_GENERATION_ENDPOINT = '/oauth2/token';
const TOKEN_VALIDATION_ENDPOINT = '/oauth2/validate';

const SCOPES_BY_ROLE: Record<AccountRole, string[]> = {
  bot: ['chat:read', 'chat:edit', 'clips:edit', 'moderator:read:followers', 'moderator:manage:banned_users'],
  broadcaster: ['channel:manage:broadcast', 'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'channel:read:redemptions', 'channel:manage:vips'],
};

/** The scopes an account needs for all of its roles, without repeats, in a stable order. */
export const getScopesForRoles = (roles: Iterable<AccountRole>): string[] => (
  [...new Set([...roles].flatMap((role) => SCOPES_BY_ROLE[role]))].sort()
);

/**
 * Twitch's authorization page for these scopes. `state` comes back in the redirect and ties it to
 * the login that opened it. force_verify shows the page even when the browser's account already
 * authorized the app, so the person can see which account is logged in and switch it (the panel
 * login skips it: any account may log in to the panel).
 */
export const buildLoginUrl = (scopes: string[], state: string, { forceVerify = true } = {}): string => {
  const { clientId, loginRedirectUri } = getAppConfig().twitch;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: loginRedirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    state,
    ...(forceVerify ? { force_verify: 'true' } : {}),
  });
  return `${BASE_AUTH_URL}/oauth2/authorize?${params.toString()}`;
};

/** Exchanges the code of a login redirect for the account's tokens. */
export const fetchTokens = async (code: string, username: string, scopes: string[]): Promise<Tokens> => {
  try {
    logger.info(`Requesting new tokens for ${username}...`);
    const { clientId, clientSecret, loginRedirectUri } = getAppConfig().twitch;
    const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, null, {
      params: {
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: loginRedirectUri,
        grant_type: 'authorization_code',
        scope: scopes.join(' '),
        code,
      },
    });
    logger.info(`Tokens retrieved successfully for ${username}.`);
    return { access_token: response.data.access_token, refresh_token: response.data.refresh_token };
  } catch {
    logger.error(`Error fetching tokens for ${username}.`);
    throw new Error('Twitch did not return the tokens of the login. Try again.');
  }
};

/** The account and the scopes of an access token, or undefined when Twitch does not accept it. */
export const validateAccessToken = async (accessToken: string): Promise<ValidIdentity | undefined> => {
  try {
    logger.info('Validating access token...');
    const response = await axios.get<ValidatedToken>(`${BASE_AUTH_URL}${TOKEN_VALIDATION_ENDPOINT}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const { user_id: userId, login, scopes } = response.data;
    if (!userId || !login) {
      throw new Error('Twitch returned an incomplete token identity.');
    }
    logger.info('Access token is valid.');
    return { user_id: userId, login: login.toLowerCase(), scopes: Array.isArray(scopes) ? scopes : [] };
  } catch {
    logger.info('Access token validation failed.');
    return undefined;
  }
};

/** New tokens for a refresh token (Twitch may hand back the same refresh token). */
export const refreshAccessToken = async (refreshToken: string): Promise<Tokens> => {
  const { clientId, clientSecret } = getAppConfig().twitch;
  const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, null, {
    params: {
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
  });
  return { access_token: response.data.access_token, refresh_token: response.data.refresh_token };
};

/**
 * Whether a refresh failed because Twitch no longer accepts the refresh token (revoked, the password
 * changed, or expired): it answers 400 (`"message": "Invalid refresh token"`) or 401, not a 5xx or a
 * network error, which say nothing about the token.
 */
export const isRejectedRefresh = (error: unknown): boolean => {
  const status = axios.isAxiosError(error) ? error.response?.status : undefined;
  return status === 400 || status === 401;
};

/** Rejects tokens that Twitch says belong to another account than the one they are stored for. */
const assertTokenAccount = (account: TwitchAccount, identity: TwitchIdentity): void => {
  if (identity.user_id !== account.twitchId) {
    throw new Error(`The stored token of "${account.twitchUsername}" belongs to "${identity.login}".`);
  }
};

export const missingScopes = (identity: ValidIdentity, scopes: string[]): string[] => (
  scopes.filter((scope) => !identity.scopes.includes(scope))
);

/**
 * Valid stored tokens of an account and their scopes, refreshed when they expired. Undefined when
 * the account has no tokens or its refresh token expired. Never opens a login.
 */
const loadValidTokens = async (repos: Repositories, account: TwitchAccount): Promise<ValidTokens | undefined> => {
  const tokens = await repos.tokens.loadAccountTokens(account.twitchId);
  if (!tokens) return undefined;

  const identity = await validateAccessToken(tokens.access_token);
  if (identity) {
    assertTokenAccount(account, identity);
    return { tokens, identity };
  }

  try {
    logger.info(`Refreshing tokens for ${account.twitchUsername}...`);
    const newTokens = await refreshAccessToken(tokens.refresh_token);
    const newIdentity = await validateAccessToken(newTokens.access_token);
    if (!newIdentity) throw new Error(`The refreshed access token for ${account.twitchUsername} could not be validated.`);
    assertTokenAccount(account, newIdentity);
    await repos.tokens.saveAccountTokens(newIdentity, newTokens);
    logger.info(`Tokens refreshed successfully for ${account.twitchUsername}.`);
    return { tokens: newTokens, identity: newIdentity };
  } catch (error) {
    if (isRejectedRefresh(error)) {
      logger.error(`Tokens expired for ${account.twitchUsername}. Log in again with yarn channel:add <broadcaster> <bot>.`);
      return undefined;
    }
    logger.error(`Error refreshing tokens for ${account.twitchUsername}.`);
    throw error;
  }
};

/**
 * Valid tokens of a stored account (a channel's broadcaster or bot), refreshed when they expired.
 * Never opens a login: it returns undefined when the account has no tokens or has to log in again.
 * One-off: scripts use it. A running server reads tokens through its AccountTokenStore.
 */
export const getAccountTokens = async (repos: Repositories, account: TwitchAccount): Promise<Tokens | undefined> => (
  (await loadValidTokens(repos, account))?.tokens
);

/**
 * The single owner of an account's tokens in a process: concurrent reads of the same account share
 * one validation and at most one refresh, so the refresh token is never used twice.
 */
export interface AccountTokenStore {
  /** Valid tokens and their identity, refreshed when they expired; undefined without usable tokens. */
  load: (account: TwitchAccount) => Promise<ValidTokens | undefined>;
  get: (account: TwitchAccount) => Promise<Tokens | undefined>;
}

export const createAccountTokenStore = (repos: Repositories): AccountTokenStore => {
  const inFlight = new Map<string, Promise<ValidTokens | undefined>>();
  const load = (account: TwitchAccount): Promise<ValidTokens | undefined> => {
    const running = inFlight.get(account.twitchId);
    if (running) return running;
    const loading = loadValidTokens(repos, account).finally(() => inFlight.delete(account.twitchId));
    inFlight.set(account.twitchId, loading);
    return loading;
  };
  return {
    load,
    get: async (account) => (await load(account))?.tokens,
  };
};
