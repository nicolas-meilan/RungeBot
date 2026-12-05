import logger from '../utils/logger';
import { decrypt, encrypt } from '../utils/encryption';
import { getBroadcasterUsername } from '../config/activeChannel';
import type { UserRepository } from './users';
import type { ChannelRepository } from './channels';
import type { Database } from './database';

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

export type StoredTokens = Tokens & {
  userId?: number;
};

/** Encrypted OAuth tokens of the broadcaster and of the bot of their channel. */
export interface TokenRepository {
  loadTokens: (account: string) => Promise<StoredTokens | undefined>;
  saveTokens: (account: string, tokens: Tokens, identity?: TwitchIdentity) => Promise<void>;
  deleteTokens: (account: string) => Promise<void>;
  /** Tokens of a stored account, by Twitch ID. Used while the bot runs, for every channel. */
  loadAccountTokens: (twitchId: string) => Promise<Tokens | undefined>;
  /** Replaces the tokens of the account the identity belongs to, updating its login if it changed. */
  saveAccountTokens: (identity: TwitchIdentity, tokens: Tokens) => Promise<void>;
}

export const createTokenRepository = (db: Database, { users, channels }: { users: UserRepository; channels: ChannelRepository }): TokenRepository => {
  const { run, get } = db;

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
    const broadcaster = await users.getUserByUsername(getBroadcasterUsername());
    if (!broadcaster) throw new Error('Log in with the broadcaster account before the bot account.');
    if (broadcaster.twitchId === identity.user_id) {
      throw new Error('The bot must be a different Twitch account than the broadcaster.');
    }

    const botUser = await users.ensureUser(identity.user_id, identity.login);
    await channels.assignBotToChannel(broadcaster.id, await channels.ensureBot(botUser.id));
    await saveUserTokens(botUser.id, tokens);
  };

  const loadTokens = async (account: string): Promise<StoredTokens | undefined> => {
    if (account === BOT_ACCOUNT) {
      const bot = await channels.getChannelBot(getBroadcasterUsername());
      return bot && loadUserTokens(bot.id);
    }

    const user = await users.getUserByUsername(account);
    const tokens = user && await loadUserTokens(user.id);
    return tokens && { ...tokens, userId: user.id };
  };

  const saveTokens = async (
    account: string,
    tokens: Tokens,
    identity?: TwitchIdentity,
  ): Promise<void> => {
    if (!identity) throw new Error('Twitch identity is required to store OAuth tokens.');
    if (account === BOT_ACCOUNT) {
      await saveBotTokens(tokens, identity);
      return;
    }

    const user = await users.ensureUser(identity.user_id, identity.login);
    await channels.ensureChannelSettings(user.id);
    await saveUserTokens(user.id, tokens);
  };

  const deleteTokens = async (account: string): Promise<void> => {
    try {
      const user = account === BOT_ACCOUNT
        ? await channels.getChannelBot(getBroadcasterUsername())
        : await users.getUserByUsername(account);
      if (user) await run('DELETE FROM oauth_tokens WHERE user_id = ?', [user.id]);

      logger.info(`Tokens for account ${account} have been deleted.`);
    } catch (error) {
      logger.error(`Error deleting tokens for account ${account}:`, error);
      throw error;
    }
  };

  const loadAccountTokens = async (twitchId: string): Promise<Tokens | undefined> => {
    const user = await users.getUserByTwitchId(twitchId);
    return user && loadUserTokens(user.id);
  };

  const saveAccountTokens = async (identity: TwitchIdentity, tokens: Tokens): Promise<void> => {
    const user = await users.ensureUser(identity.user_id, identity.login);
    await saveUserTokens(user.id, tokens);
  };

  return {
    loadTokens,
    saveTokens,
    deleteTokens,
    loadAccountTokens,
    saveAccountTokens,
  };
};
