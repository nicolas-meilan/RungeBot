import axios, { AxiosError } from 'axios';
import http from 'http';
import { BASE_AUTH_URL } from '@twitch-bot/core/configuration/constants';
import { openBrowser } from './browser';
import type { Tokens, TwitchIdentity, TwitchUser } from '@twitch-bot/core/domain/accounts';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import type { TwitchAccount } from '@twitch-bot/core/domain/channel';
import logger from '@twitch-bot/core/utils/logger';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import { normalizeTwitchUsername } from '@twitch-bot/core/utils/twitchUsername';

/** What an account does in some channel. Its token needs the scopes of every role it has. */
export type AccountRole = 'broadcaster' | 'bot';

type ValidatedToken = TwitchIdentity & { expires_in: number; scopes?: string[] };
type ValidIdentity = TwitchIdentity & { scopes: string[] };

const TOKENS_GENERATION_ENDPOINT = '/oauth2/token';
const TOKEN_VALIDATION_ENDPOINT = '/oauth2/validate';
const LOCAL_ENVIRONMENT = 'local';

const SCOPES_BY_ROLE: Record<AccountRole, string[]> = {
  bot: ['chat:read', 'chat:edit', 'clips:edit', 'moderator:read:followers', 'moderator:manage:banned_users'],
  broadcaster: ['channel:manage:broadcast', 'moderator:read:followers', 'channel:read:subscriptions', 'bits:read', 'channel:read:redemptions', 'channel:manage:vips'],
};

/** The scopes an account needs for all of its roles, without repeats, in a stable order. */
export const getScopesForRoles = (roles: Iterable<AccountRole>): string[] => (
  [...new Set([...roles].flatMap((role) => SCOPES_BY_ROLE[role]))].sort()
);

// force_verify shows Twitch's authorization page even when the browser's account already authorized
// the app, so the person can see which account is logged in and switch it before authorizing.
const buildLoginUrl = (scopes: string[]) => {
  const { clientId, loginRedirectUri } = getAppConfig().twitch;
  return `${BASE_AUTH_URL}/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(loginRedirectUri)}&response_type=code&scope=${encodeURIComponent(scopes.join(' '))}&force_verify=true`;
};

const dispatchLogin = (username: string, scopes: string[]) => {
  logger.info(`Awaiting login for ${username}...`);
  const { environment } = getAppConfig();
  if (!environment || environment === LOCAL_ENVIRONMENT) {
    openBrowser(buildLoginUrl(scopes));
    return;
  }

  logger.info(`Please open the following URL in your browser and log in as ${username}:`);
  logger.info(buildLoginUrl(scopes));
};

const obtainLoginCodeFromRedirect = () => new Promise<string>((resolve) => {
  const server = http.createServer(async (req, res) => {
    const code = new URLSearchParams((req.url || '').split('?')[1]).get('code');
    if (code) {
      res.end('<h1>Success, you can close this window.</h1>');
      logger.info('Login success');
      server.close();
      resolve(code);
    }
  });
  server.listen(getAppConfig().twitch.loginPort);
});

const fetchTokens = async (code: string, username: string, scopes: string[]): Promise<Tokens> => {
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
    throw new Error('Error fetching tokens');
  }
};

/** The account and the scopes of an access token, or undefined when Twitch does not accept it. */
const validateAccessToken = async (accessToken: string): Promise<ValidIdentity | undefined> => {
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

const isInvalidGrant = (error: unknown): boolean => (
  (error as AxiosError<{ error: string }>).response?.data?.error === 'invalid_grant'
);

/** Rejects tokens that Twitch says belong to another account than the one they are stored for. */
const assertTokenAccount = (account: TwitchAccount, identity: TwitchIdentity): void => {
  if (identity.user_id !== account.twitchId) {
    throw new Error(`The stored token of "${account.twitchUsername}" belongs to "${identity.login}".`);
  }
};

const missingScopes = (identity: ValidIdentity, scopes: string[]): string[] => (
  scopes.filter((scope) => !identity.scopes.includes(scope))
);

/**
 * Valid stored tokens of an account and their scopes, refreshed when they expired. Undefined when
 * the account has no tokens or its refresh token expired. Never opens a login.
 */
const loadValidTokens = async (
  repos: Repositories,
  account: TwitchAccount,
): Promise<{ tokens: Tokens; identity: ValidIdentity } | undefined> => {
  const tokens = await repos.tokens.loadAccountTokens(account.twitchId);
  if (!tokens) return undefined;

  const identity = await validateAccessToken(tokens.access_token);
  if (identity) {
    assertTokenAccount(account, identity);
    return { tokens, identity };
  }

  try {
    logger.info(`Refreshing tokens for ${account.twitchUsername}...`);
    const { clientId, clientSecret } = getAppConfig().twitch;
    const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, null, {
      params: {
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
      },
    });
    const newTokens = { access_token: response.data.access_token, refresh_token: response.data.refresh_token };
    const newIdentity = await validateAccessToken(newTokens.access_token);
    if (!newIdentity) throw new Error(`The refreshed access token for ${account.twitchUsername} could not be validated.`);
    assertTokenAccount(account, newIdentity);
    await repos.tokens.saveAccountTokens(newIdentity, newTokens);
    logger.info(`Tokens refreshed successfully for ${account.twitchUsername}.`);
    return { tokens: newTokens, identity: newIdentity };
  } catch (error) {
    if (isInvalidGrant(error)) {
      logger.error(`Tokens expired for ${account.twitchUsername}. Log in again with yarn channel:add <broadcaster> <bot>.`);
      return undefined;
    }
    logger.error(`Error refreshing tokens for ${account.twitchUsername}.`);
    throw error;
  }
};

/**
 * Valid tokens of a stored account (a channel's broadcaster or bot), refreshed when they expired.
 * Used while the bot runs, so it never opens a login: it returns undefined when the account has no
 * tokens or has to log in again.
 */
export const getAccountTokens = async (repos: Repositories, account: TwitchAccount): Promise<Tokens | undefined> => (
  (await loadValidTokens(repos, account))?.tokens
);

/** The roles an account already has in any channel, plus the one it is being logged in for. */
const getRequiredRoles = async (repos: Repositories, user: TwitchUser | undefined, role: AccountRole): Promise<AccountRole[]> => {
  const roles = new Set<AccountRole>([role]);
  if (user) {
    const { broadcaster, bot } = await repos.channels.getAccountRoles(user.id);
    if (broadcaster) roles.add('broadcaster');
    if (bot) roles.add('bot');
  }
  return [...roles];
};

/**
 * Makes sure a Twitch account has stored tokens with the scopes of every role it has, logging it in
 * when they are missing, expired, or lack a scope. The login must be authorized by that same
 * account; otherwise nothing is stored. Returns the stored account.
 */
const ensureAccountLogin = async (repos: Repositories, usernameArgument: string, role: AccountRole): Promise<TwitchUser> => {
  const username = normalizeTwitchUsername(usernameArgument);
  if (!username) throw new Error(`"${usernameArgument}" is not a valid Twitch username.`);

  const stored = await repos.users.getUserByUsername(username);
  const scopes = getScopesForRoles(await getRequiredRoles(repos, stored, role));
  const current = stored && await loadValidTokens(repos, stored);
  if (stored && current) {
    const missing = missingScopes(current.identity, scopes);
    if (!missing.length) {
      logger.info(`${username} is already logged in.`);
      return stored;
    }
    logger.info(`${username} has to log in again to grant: ${missing.join(', ')}.`);
  }

  dispatchLogin(username, scopes);
  const code = await obtainLoginCodeFromRedirect();
  const tokens = await fetchTokens(code, username, scopes);
  const identity = await validateAccessToken(tokens.access_token);
  if (!identity) throw new Error(`The access token for ${username} could not be validated.`);
  if (identity.login !== username) {
    throw new Error(`Twitch authorized "${identity.login}", not "${username}". Log in to Twitch as ${username} and try again.`);
  }
  if (stored && identity.user_id !== stored.twitchId) {
    throw new Error(`"${username}" now belongs to another Twitch account than the stored one.`);
  }
  const missing = missingScopes(identity, scopes);
  if (missing.length) throw new Error(`The login of ${username} did not grant: ${missing.join(', ')}.`);

  return repos.tokens.saveAccountTokens(identity, tokens);
};

/** Logs in a broadcaster when needed and creates their channel. Returns the broadcaster's account. */
export const ensureBroadcasterLogin = async (repos: Repositories, username: string): Promise<TwitchUser> => {
  const broadcaster = await ensureAccountLogin(repos, username, 'broadcaster');
  await repos.channels.ensureChannelSettings(broadcaster.id);
  return broadcaster;
};

/**
 * Logs in the bot of a broadcaster's channel when needed and assigns it to the channel. A bot that
 * already has tokens with every scope it needs is only assigned. The bot may be the broadcaster's
 * own account: its token then carries the scopes of both roles.
 */
export const ensureBotLogin = async (repos: Repositories, broadcaster: TwitchUser, botUsername: string): Promise<TwitchUser> => {
  const bot = await ensureAccountLogin(repos, botUsername, 'bot');
  await repos.channels.assignBotToChannel(broadcaster.id, await repos.channels.ensureBot(bot.id));
  return bot;
};
