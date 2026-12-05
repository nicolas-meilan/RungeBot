import axios, { AxiosError } from 'axios';
import http from 'http';
import { BASE_AUTH_URL } from '../../configuration/constants';
import { openBrowser } from '../../utils/system';
import type { Tokens, TwitchIdentity } from '../../db/tokensdb';
import type { Repositories } from '../../db/repositories';
import type { TwitchAccount } from '../../domain/channel';
import logger from '../../utils/logger';
import { getBroadcasterUsername } from '../../config/activeChannel';
import { getAppConfig } from '../../config/appConfig';

const BOT_LOGIN = 'BOT_USER';

/** 'BOT_USER' for the bot, or the broadcaster's username. */
type LoginType = string;
type ValidatedToken = TwitchIdentity & { expires_in: number };

export const LoginType = {
  BotUser: BOT_LOGIN,
  /** The broadcaster set by the start command, read when it is used. */
  get BroadcastUser(): string {
    return getBroadcasterUsername();
  },
};

const TOKENS_GENERATION_ENDPOINT = '/oauth2/token';
const TOKEN_VALIDATION_ENDPOINT = '/oauth2/validate';
const LOCAL_ENVIRONMENT = 'local';

const BOT_SCOPES = 'chat:read chat:edit clips:edit moderator:read:followers moderator:manage:banned_users';
const BROADCASTER_SCOPES = 'channel:manage:broadcast moderator:read:followers channel:read:subscriptions bits:read channel:read:redemptions channel:manage:vips';

const getScopes = (type: LoginType) => (type === BOT_LOGIN ? BOT_SCOPES : BROADCASTER_SCOPES);

const buildLoginUrl = (type: LoginType) => {
  const { clientId, loginRedirectUri } = getAppConfig().twitch;
  return `${BASE_AUTH_URL}/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(loginRedirectUri)}&response_type=code&scope=${encodeURIComponent(getScopes(type))}`;
};

const dispatchLogin = (type: LoginType) => {
  logger.info(`Awaiting login for ${type}...`);
  const { environment } = getAppConfig();
  if (!environment || environment === LOCAL_ENVIRONMENT) {
    openBrowser(buildLoginUrl(type));
    return;
  }

  logger.info(`Please open the following URL in your browser to authorize the ${type}:`);
  logger.info(buildLoginUrl(type));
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

const fetchTokens = async (code: string, type: LoginType): Promise<Tokens> => {
  try {
    logger.info(`Requesting new tokens for ${type}...`);
    const { clientId, clientSecret, loginRedirectUri } = getAppConfig().twitch;
    const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, null, {
      params: {
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: loginRedirectUri,
        grant_type: 'authorization_code',
        scope: getScopes(type),
        code,
      },
    });
    logger.info(`Tokens retrieved successfully for ${type}.`);
    return response.data;
  } catch {
    logger.error(`Error fetching tokens for ${type}.`);
    throw new Error('Error fetching tokens');
  }
};

const validateAccessToken = async (accessToken: string): Promise<TwitchIdentity | undefined> => {
  try {
    logger.info('Validating access token...');
    const response = await axios.get<ValidatedToken>(`${BASE_AUTH_URL}${TOKEN_VALIDATION_ENDPOINT}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const { user_id: userId, login } = response.data;
    if (!userId || !login) {
      throw new Error('Twitch returned an incomplete token identity.');
    }
    logger.info('Access token is valid.');
    return { user_id: userId, login: login.toLowerCase() };
  } catch {
    logger.info('Access token validation failed.');
    return undefined;
  }
};

/** Stores the tokens with the account they belong to. */
const storeTokens = async (repos: Repositories, type: LoginType, tokens: Tokens, identity: TwitchIdentity): Promise<void> => {
  if (type !== LoginType.BotUser && identity.login !== type.toLowerCase()) {
    throw new Error(`The authorized Twitch account "${identity.login}" does not match "${type}".`);
  }
  await repos.tokens.saveTokens(type, tokens, identity);
};

const saveValidatedTokens = async (repos: Repositories, type: LoginType, tokens: Tokens): Promise<TwitchIdentity> => {
  const identity = await validateAccessToken(tokens.access_token);
  if (!identity) throw new Error(`The access token for ${type} could not be validated.`);
  await storeTokens(repos, type, tokens, identity);
  return identity;
};

const refreshTokens = async (repos: Repositories, refreshToken: string, type: LoginType) => {
  try {
    logger.info(`Refreshing tokens for ${type}...`);
    const { clientId, clientSecret } = getAppConfig().twitch;
    const response = await axios.post<Tokens>(`${BASE_AUTH_URL}${TOKENS_GENERATION_ENDPOINT}`, null, {
      params: {
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      },
    });
    const newTokens = {
      access_token: response.data.access_token,
      refresh_token: response.data.refresh_token,
    };
    await saveValidatedTokens(repos, type, newTokens);
    logger.info(`Tokens refreshed successfully for ${type}.`);
    return newTokens;
  } catch (error) {
    logger.error(`Error refreshing tokens for ${type}.`);
    throw error;
  }
};

const login = async (repos: Repositories, type: LoginType) => {
  dispatchLogin(type);
  const code = await obtainLoginCodeFromRedirect();
  const tokens = await fetchTokens(code, type);
  await saveValidatedTokens(repos, type, tokens);
  return tokens;
};

const getTokens = async (
  repos: Repositories,
  type: LoginType,
  { avoidLogin }: { avoidLogin: boolean } = { avoidLogin: false },
) => {
  if (!type) throw new Error('A broadcaster username is required to load user tokens.');
  const tokens = await repos.tokens.loadTokens(type);

  if (tokens) {
    logger.info(`Tokens loaded for ${type}.`);
    const identity = await validateAccessToken(tokens.access_token);
    if (identity) {
      if (type !== LoginType.BotUser && identity.login !== type.toLowerCase()) {
        throw new Error(`The token belongs to "${identity.login}", not "${type}".`);
      }
      await storeTokens(repos, type, tokens, identity);
      return tokens;
    }

    try {
      return await refreshTokens(repos, tokens.refresh_token, type);
    } catch (error) {
      logger.info(`Unable to refresh tokens for ${type}.`);
      const axiosError = error as AxiosError<{ error: string }>;
      if (axiosError.response?.data?.error === 'invalid_grant') {
        logger.info(`Tokens expired for ${type}.`);
        if (avoidLogin) return undefined;
        return login(repos, type);
      }
      throw error;
    }
  }

  if (avoidLogin) return undefined;
  return login(repos, type);
};

export const refreshBotTokens = (repos: Repositories, refreshToken: string) => refreshTokens(repos, refreshToken, LoginType.BotUser);
export const refreshBroadcastTokens = (repos: Repositories, refreshToken: string) => (
  refreshTokens(repos, refreshToken, LoginType.BroadcastUser)
);
export const getBotTokens = (repos: Repositories, params?: { avoidLogin: boolean }) => getTokens(repos, LoginType.BotUser, params);
export const getBroadcastTokens = (repos: Repositories, params?: { avoidLogin: boolean }) => (
  getTokens(repos, LoginType.BroadcastUser, params)
);

const isInvalidGrant = (error: unknown): boolean => (
  (error as AxiosError<{ error: string }>).response?.data?.error === 'invalid_grant'
);

/** Rejects tokens that Twitch says belong to another account than the one they are stored for. */
const assertTokenAccount = (account: TwitchAccount, identity: TwitchIdentity): void => {
  if (identity.user_id !== account.twitchId) {
    throw new Error(`The stored token of "${account.twitchUsername}" belongs to "${identity.login}".`);
  }
};

/**
 * Valid tokens of a stored account (a channel's broadcaster or bot), refreshed when they expired.
 * Used while the bot runs, so it never opens a login: it returns undefined when the account has no
 * tokens or has to log in again.
 */
export const getAccountTokens = async (repos: Repositories, account: TwitchAccount): Promise<Tokens | undefined> => {
  const tokens = await repos.tokens.loadAccountTokens(account.twitchId);
  if (!tokens) return undefined;

  const identity = await validateAccessToken(tokens.access_token);
  if (identity) {
    assertTokenAccount(account, identity);
    return tokens;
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
    return newTokens;
  } catch (error) {
    if (isInvalidGrant(error)) {
      logger.error(`Tokens expired for ${account.twitchUsername}. Log in again with yarn start <broadcaster-username>.`);
      return undefined;
    }
    logger.error(`Error refreshing tokens for ${account.twitchUsername}.`);
    throw error;
  }
};

export const initializeBroadcastSession = async (repos: Repositories): Promise<void> => {
  const broadcaster = getBroadcasterUsername();
  if (!broadcaster) throw new Error('Pass the Twitch username to the start command.');
  await getBroadcastTokens(repos);
  if (!await repos.users.getUserByUsername(broadcaster)) {
    throw new Error(`Could not resolve the Twitch account ID for "${broadcaster}".`);
  }
};

/** Loads (or asks to log in) the bot account and assigns it to the broadcaster's channel. */
export const initializeBotSession = async (repos: Repositories): Promise<void> => {
  await getBotTokens(repos);
  if (!await repos.channels.getChannelBot(getBroadcasterUsername())) throw new Error('Could not resolve the Twitch account of the bot.');
};
