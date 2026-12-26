import { createHash, randomBytes } from 'crypto';
import axios from 'axios';
import { BASE_AUTH_URL } from '@runge-bot/core/configuration/constants';
import type { Tokens, TwitchIdentity } from '@runge-bot/core/domain/accounts';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { TwitchAccount } from '@runge-bot/core/domain/channel';
import logger from '@runge-bot/core/utils/logger';
import { getAppConfig } from '@runge-bot/config/appConfig';

/** What an account does in some channel. Its token needs the scopes of every role it has. */
export type AccountRole = 'broadcaster' | 'bot';

type ValidatedToken = TwitchIdentity & { client_id?: string; expires_in: number; scopes?: string[] };

/** The account an access token belongs to and the scopes it grants. */
export type ValidIdentity = TwitchIdentity & { scopes: string[] };

/** Stored tokens that Twitch accepts, with the identity they belong to. */
export type ValidTokens = { tokens: Tokens; identity: ValidIdentity };

const TOKENS_GENERATION_ENDPOINT = '/oauth2/token';
const TOKEN_VALIDATION_ENDPOINT = '/oauth2/validate';
const TOKEN_REVOCATION_ENDPOINT = '/oauth2/revoke';

/** A request on a cut connection may never answer, and the rest of the account waits for it. */
const REQUEST_TIMEOUT_MS = 10_000;
/** Longer: a refresh whose answer is lost may spend the refresh token. */
const REFRESH_TIMEOUT_MS = 30_000;

/** Lets the panel read which channels the account moderates (its panel login is the broadcaster login). */
export const MODERATED_CHANNELS_SCOPE = 'user:read:moderated_channels';

/** Reading who is in the chat (GET /helix/chat/chatters). Logins older than this scope lack it until they log in again. */
export const CHATTERS_SCOPE = 'moderator:read:chatters';

const SCOPES_BY_ROLE: Record<AccountRole, string[]> = {
  bot: ['chat:read', 'chat:edit', 'clips:edit', 'moderator:read:followers', 'moderator:manage:banned_users'],
  broadcaster: [
    'channel:manage:broadcast', 'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'channel:read:redemptions',
    'channel:manage:vips', MODERATED_CHANNELS_SCOPE,
    // The panel's Twitch presets (apps/web/src/content/commands/twitchPresets.ts).
    'channel:manage:moderators', 'channel:manage:polls', 'channel:manage:predictions', 'channel:manage:raids',
    'channel:edit:commercial', 'channel:read:ads', 'channel:manage:ads',
    'moderator:manage:announcements', 'moderator:manage:shoutouts', 'moderator:manage:chat_settings', 'moderator:manage:chat_messages',
    'moderator:manage:shield_mode', 'moderator:manage:warnings', 'moderator:manage:blocked_terms',
    // {CHATTERS} (chatters.ts).
    CHATTERS_SCOPE,
  ],
};

/** The scopes an account needs for all of its roles, without repeats, in a stable order. */
export const getScopesForRoles = (roles: Iterable<AccountRole>): string[] => (
  [...new Set([...roles].flatMap((role) => SCOPES_BY_ROLE[role]))].sort()
);

/**
 * What a panel login asks for: the broadcaster's scopes and the bot's, in one Twitch page, so the account can be its
 * own channel's bot from its first login (LoginFlow.completeBroadcaster).
 */
export const getPanelLoginRequestScopes = (): string[] => getScopesForRoles(['broadcaster', 'bot']);

/**
 * The app's credentials for the token endpoint: the client ID, plus the secret of the private app.
 * The public app (the desktop distribution) has no secret.
 */
const clientCredentials = (): { client_id: string; client_secret?: string } => {
  const { clientId, clientSecret } = getAppConfig().twitch;
  return clientSecret ? { client_id: clientId, client_secret: clientSecret } : { client_id: clientId };
};

/**
 * A new PKCE code verifier for one login: 32 random bytes, 43 base64url characters. Every login uses
 * PKCE: the public app cannot log in without it, and the private app accepts it too.
 */
export const createCodeVerifier = (): string => randomBytes(32).toString('base64url');

const codeChallengeOf = (codeVerifier: string): string => createHash('sha256').update(codeVerifier).digest('base64url');

/**
 * Twitch's authorization page for these scopes. `state` comes back in the redirect and ties it to
 * the login that opened it; the code it brings is exchanged with the same `codeVerifier`.
 * force_verify shows the page even when the browser's account already authorized the app, so the
 * person can see which account is logged in and switch it (only the second login of a panel login
 * skips it: the account was just chosen).
 */
export const buildLoginUrl = (
  scopes: string[],
  state: string,
  codeVerifier: string,
  { forceVerify = true } = {},
): string => {
  const { clientId, loginRedirectUri } = getAppConfig().twitch;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: loginRedirectUri,
    response_type: 'code',
    scope: scopes.join(' '),
    state,
    code_challenge: codeChallengeOf(codeVerifier),
    code_challenge_method: 'S256',
    ...(forceVerify ? { force_verify: 'true' } : {}),
  });
  return `${BASE_AUTH_URL}/oauth2/authorize?${params.toString()}`;
};

/** Exchanges the code of a login redirect for the account's tokens, with the login's PKCE verifier. */
export const fetchTokens = async (code: string, codeVerifier: string, username: string, scopes: string[]): Promise<Tokens> => {
  try {
    logger.info(`Requesting new tokens for ${username}...`);
    const { loginRedirectUri } = getAppConfig().twitch;
    const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, null, {
      params: {
        ...clientCredentials(),
        code_verifier: codeVerifier,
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

/** The grant of Twitch's Device Code Flow, when the app asks whether the person authorized its code. */
export const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

const DEVICE_AUTHORIZATION_ENDPOINT = '/oauth2/device';

const FORM_HEADERS = { 'Content-Type': 'application/x-www-form-urlencoded' };

/**
 * A code for the person to authorize the app on Twitch's activation page (Device Code Flow): any browser or phone,
 * signed in to Twitch with whatever service they use. Only the public app (the desktop distribution) may ask for one.
 */
export interface DeviceAuthorization {
  /** What the app sends to ask whether it was authorized. Never shown. */
  deviceCode: string;
  /** What the person sees, and may type on the activation page. */
  userCode: string;
  /** The activation page, with the code already filled in. */
  verificationUri: string;
  expiresInMs: number;
  /** How long to wait between two questions. */
  intervalMs: number;
}

interface DeviceAuthorizationResponse {
  device_code?: unknown;
  user_code?: unknown;
  verification_uri?: unknown;
  expires_in?: unknown;
  interval?: unknown;
}

const positiveSeconds = (value: unknown, fallback: number): number => (
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
);

/** Asks Twitch for a code that authorizes these scopes (POST /oauth2/device). */
export const startDeviceAuthorization = async (scopes: string[]): Promise<DeviceAuthorization> => {
  let data: DeviceAuthorizationResponse;
  try {
    const response = await axios.post<DeviceAuthorizationResponse>(
      `${BASE_AUTH_URL}${DEVICE_AUTHORIZATION_ENDPOINT}`,
      new URLSearchParams({ client_id: getAppConfig().twitch.clientId, scopes: scopes.join(' ') }).toString(),
      { headers: FORM_HEADERS },
    );
    data = response.data;
  } catch {
    logger.error('Twitch did not give a login code.');
    throw new Error('Twitch did not give a login code. Try again.');
  }
  const { device_code: deviceCode, user_code: userCode, verification_uri: verificationUri } = data;
  if (typeof deviceCode !== 'string' || typeof userCode !== 'string' || typeof verificationUri !== 'string'
    || !verificationUri.startsWith('https://')) {
    logger.error('Twitch answered an incomplete login code.');
    throw new Error('Twitch did not give a login code. Try again.');
  }
  return {
    deviceCode,
    userCode,
    verificationUri,
    // Twitch's examples: 30 minutes, every 5 seconds.
    expiresInMs: positiveSeconds(data.expires_in, 1800) * 1000,
    intervalMs: positiveSeconds(data.interval, 5) * 1000,
  };
};

/** What Twitch says of a code: not authorized yet, ask less often, authorized (its tokens), refused, or no answer. */
export type DeviceAuthorizationPoll =
  | { status: 'pending' }
  | { status: 'slow-down' }
  | { status: 'done'; tokens: Tokens }
  | { status: 'refused'; reason: string }
  | { status: 'unavailable' };

/**
 * Asks Twitch whether the person authorized the code (POST /oauth2/token with the device code grant). While they
 * did not, Twitch answers 400 `authorization_pending`; another 400 (the code was used, expired, or refused) ends it.
 * A network error or a 5xx says nothing about the code: `unavailable`, ask again later.
 */
export const pollDeviceAuthorization = async (deviceCode: string, scopes: string[]): Promise<DeviceAuthorizationPoll> => {
  try {
    const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, new URLSearchParams({
      ...clientCredentials(),
      scopes: scopes.join(' '),
      device_code: deviceCode,
      grant_type: DEVICE_CODE_GRANT,
    }).toString(), { headers: FORM_HEADERS });
    const { access_token: accessToken, refresh_token: refreshToken } = response.data;
    if (typeof accessToken !== 'string' || typeof refreshToken !== 'string') return { status: 'unavailable' };
    return { status: 'done', tokens: { access_token: accessToken, refresh_token: refreshToken } };
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (status !== 400 && status !== 401 && status !== 403) return { status: 'unavailable' };
    const { message } = ((axios.isAxiosError(error) ? error.response?.data : undefined) ?? {}) as { message?: unknown };
    const reason = typeof message === 'string' && message ? message : 'refused';
    if (reason === 'authorization_pending') return { status: 'pending' };
    if (reason === 'slow_down') return { status: 'slow-down' };
    return { status: 'refused', reason };
  }
};

/**
 * The account and the scopes of an access token, or undefined when Twitch does not accept it or it
 * belongs to another Twitch app (tokens stored by the other distribution): that account logs in again.
 * `throwWithoutAnswer` throws when Twitch could not be asked, which says nothing about the token.
 */
export const validateAccessToken = async (
  accessToken: string,
  { throwWithoutAnswer = false } = {},
): Promise<ValidIdentity | undefined> => {
  try {
    logger.info('Validating access token...');
    const response = await axios.get<ValidatedToken>(`${BASE_AUTH_URL}${TOKEN_VALIDATION_ENDPOINT}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: REQUEST_TIMEOUT_MS,
    });
    const { user_id: userId, login, scopes, client_id: tokenClientId } = response.data;
    if (!userId || !login) {
      throw new Error('Twitch returned an incomplete token identity.');
    }
    if (tokenClientId && tokenClientId !== getAppConfig().twitch.clientId) {
      logger.info('The access token belongs to another Twitch app: the account has to log in again.');
      return undefined;
    }
    logger.info('Access token is valid.');
    return { user_id: userId, login: login.toLowerCase(), scopes: Array.isArray(scopes) ? scopes : [] };
  } catch (error) {
    logger.info('Access token validation failed.');
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    if (throwWithoutAnswer && axios.isAxiosError(error) && (status === undefined || status >= 500)) throw error;
    return undefined;
  }
};

/**
 * Asks Twitch to revoke an access token of this app (POST /oauth2/revoke, client ID and token, no
 * secret). False when Twitch did not accept it (already invalid, or Twitch failed): the caller deletes
 * the stored tokens anyway. Twitch documents only access tokens for this endpoint.
 */
export const revokeAccessToken = async (accessToken: string): Promise<boolean> => {
  try {
    await axios.post(`${BASE_AUTH_URL}${TOKEN_REVOCATION_ENDPOINT}`, new URLSearchParams({
      client_id: getAppConfig().twitch.clientId,
      token: accessToken,
    }).toString(), { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    return true;
  } catch {
    logger.info('Twitch did not revoke the access token (it may be invalid already).');
    return false;
  }
};

/**
 * New tokens for a refresh token. The private app may hand back the same refresh token; the public
 * app's refresh tokens work once (and expire after 30 days), so the new one must be stored.
 */
export const refreshAccessToken = async (refreshToken: string): Promise<Tokens> => {
  const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, null, {
    params: {
      ...clientCredentials(),
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    },
    timeout: REFRESH_TIMEOUT_MS,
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
 * The tokens another process stored after refreshing the same refresh token first (a script while
 * the server runs): with the public app a refresh token works once, so ours was just spent.
 */
const loadTokensRefreshedElsewhere = async (
  repos: Repositories,
  account: TwitchAccount,
  spent: Tokens,
): Promise<ValidTokens | undefined> => {
  const latest = await repos.tokens.loadAccountTokens(account.twitchId);
  if (!latest || latest.refresh_token === spent.refresh_token) return undefined;
  const identity = await validateAccessToken(latest.access_token);
  if (!identity) return undefined;
  assertTokenAccount(account, identity);
  logger.info(`Another process refreshed the tokens of ${account.twitchUsername} first.`);
  return { tokens: latest, identity };
};

/**
 * Valid stored tokens of an account and their scopes, refreshed when they expired. Undefined when
 * the account has no tokens or its refresh token expired. Never opens a login.
 */
const loadValidTokens = async (
  repos: Repositories,
  account: TwitchAccount,
  onLoginExpired?: (account: TwitchAccount) => void,
): Promise<ValidTokens | undefined> => {
  const tokens = await repos.tokens.loadAccountTokens(account.twitchId);
  if (!tokens) return undefined;

  // Without an answer nothing is refreshed: the public app's refresh token works once, and a network
  // that fails could lose the new one.
  const identity = await validateAccessToken(tokens.access_token, { throwWithoutAnswer: true });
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
      const refreshedElsewhere = await loadTokensRefreshedElsewhere(repos, account, tokens);
      if (refreshedElsewhere) return refreshedElsewhere;
      // Useless tokens go, so the channels of the account stop counting as ready until it logs in again.
      await repos.tokens.deleteAccountTokens(account.twitchId, tokens.refresh_token);
      logger.error(`Tokens expired for ${account.twitchUsername}. Log in again from the panel or with yarn channel:add <broadcaster> <bot>.`);
      onLoginExpired?.(account);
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
  /** Also calls `listener` when Twitch rejects an account's refresh token (its tokens were deleted). Returns the unsubscribe. */
  onLoginExpired: (listener: (account: TwitchAccount) => void) => () => void;
}

export interface AccountTokenStoreOptions {
  /** Called when Twitch rejects an account's refresh token: the account has to log in again. */
  onLoginExpired?: (account: TwitchAccount) => void;
}

export const createAccountTokenStore = (repos: Repositories, options: AccountTokenStoreOptions = {}): AccountTokenStore => {
  const inFlight = new Map<string, Promise<ValidTokens | undefined>>();
  const listeners = new Set<(account: TwitchAccount) => void>();
  const loginExpired = (account: TwitchAccount): void => {
    options.onLoginExpired?.(account);
    for (const listener of listeners) listener(account);
  };
  const load = (account: TwitchAccount): Promise<ValidTokens | undefined> => {
    const running = inFlight.get(account.twitchId);
    if (running) return running;
    const loading = loadValidTokens(repos, account, loginExpired).finally(() => inFlight.delete(account.twitchId));
    inFlight.set(account.twitchId, loading);
    return loading;
  };
  return {
    load,
    get: async (account) => (await load(account))?.tokens,
    onLoginExpired: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
