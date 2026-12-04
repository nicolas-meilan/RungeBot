import logger from '../utils/logger';
import { decrypt, encrypt } from '../utils/encryption';
import { getBroadcasterUsername } from '../utils/twitchUsername';
import db from './index';
import { ensureUser, getUserByUsername } from './users';
import { assignBotToChannel, ensureBot, ensureChannelSettings, getChannelBot } from './channels';

/** Stands for the bot of the current broadcaster's channel (BROADCAST_USERNAME). */
const BOT_ACCOUNT = 'BOT_USER';

export type Tokens = {
  access_token: string;
  refresh_token: string;
};

export type TwitchIdentity = {
  user_id: string;
  login: string;
};

type StoredTokens = Tokens & {
  userId?: number;
};

const get = <T>(query: string, params: unknown[] = []): Promise<T | undefined> => new Promise((resolve, reject) => {
  db.get<T>(query, params, (error, row) => {
    if (error) {
      reject(error);
      return;
    }

    resolve(row);
  });
});

const run = (query: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  db.run(query, params, (error) => {
    if (error) {
      reject(error);
      return;
    }

    resolve();
  });
});

const loadUserTokens = async (userId: number): Promise<Tokens | undefined> => {
  const row = await get<Tokens>('SELECT access_token, refresh_token FROM oauth_tokens WHERE user_id = ?', [userId]);
  return row && { access_token: decrypt(row.access_token), refresh_token: decrypt(row.refresh_token) };
};

const saveUserTokens = async (userId: number, { access_token, refresh_token }: Tokens): Promise<void> => {
  await run(`
    INSERT INTO oauth_tokens (user_id, access_token, refresh_token) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      access_token = excluded.access_token,
      refresh_token = excluded.refresh_token
  `, [userId, encrypt(access_token), encrypt(refresh_token)]);
};

/**
 * Stores the bot's tokens and assigns the bot to the current broadcaster's channel. The broadcaster
 * logs in first. The bot must be another account until both scope sets can be requested in one login.
 */
const saveBotTokens = async (tokens: Tokens, identity: TwitchIdentity): Promise<void> => {
  const broadcaster = await getUserByUsername(getBroadcasterUsername());
  if (!broadcaster) throw new Error('Log in with the broadcaster account before the bot account.');
  if (broadcaster.twitchId === identity.user_id) {
    throw new Error('The bot must be a different Twitch account than the broadcaster.');
  }

  const botUser = await ensureUser(identity.user_id, identity.login);
  await assignBotToChannel(broadcaster.id, await ensureBot(botUser.id));
  await saveUserTokens(botUser.id, tokens);
};

export const loadTokens = async (account: string): Promise<StoredTokens | undefined> => {
  if (account === BOT_ACCOUNT) {
    const bot = await getChannelBot(getBroadcasterUsername());
    return bot && loadUserTokens(bot.id);
  }

  const user = await getUserByUsername(account);
  const tokens = user && await loadUserTokens(user.id);
  return tokens && { ...tokens, userId: user.id };
};

export const saveTokens = async (
  account: string,
  tokens: Tokens,
  identity?: TwitchIdentity,
): Promise<void> => {
  if (!identity) throw new Error('Twitch identity is required to store OAuth tokens.');
  if (account === BOT_ACCOUNT) {
    await saveBotTokens(tokens, identity);
    return;
  }

  const user = await ensureUser(identity.user_id, identity.login);
  await ensureChannelSettings(user.id);
  await saveUserTokens(user.id, tokens);
};

export const deleteTokens = async (account: string): Promise<void> => {
  try {
    const user = account === BOT_ACCOUNT
      ? await getChannelBot(getBroadcasterUsername())
      : await getUserByUsername(account);
    if (user) await run('DELETE FROM oauth_tokens WHERE user_id = ?', [user.id]);

    logger.info(`Tokens for account ${account} have been deleted.`);
  } catch (error) {
    logger.error(`Error deleting tokens for account ${account}:`, error);
    throw error;
  }
};
