import { decrypt, encrypt } from '../utils/encryption';
import type { TwitchUser, UserRepository } from './users';
import type { Database } from './database';

export type Tokens = {
  access_token: string;
  refresh_token: string;
};

export type TwitchIdentity = {
  user_id: string;
  login: string;
};

/** Encrypted OAuth tokens, one pair per Twitch account, whatever roles the account has. */
export interface TokenRepository {
  /** Tokens of a stored account, by Twitch ID. */
  loadAccountTokens: (twitchId: string) => Promise<Tokens | undefined>;
  /** Stores the account the identity belongs to (updating its login if it changed) and replaces its tokens. */
  saveAccountTokens: (identity: TwitchIdentity, tokens: Tokens) => Promise<TwitchUser>;
  /** Deletes the tokens of an account. Returns whether it had any. */
  deleteAccountTokens: (twitchId: string) => Promise<boolean>;
}

export const createTokenRepository = (db: Database, { users }: { users: UserRepository }): TokenRepository => {
  const { run, get } = db;

  const loadAccountTokens = async (twitchId: string): Promise<Tokens | undefined> => {
    const user = await users.getUserByTwitchId(twitchId);
    if (!user) return undefined;
    const row = await get<Tokens>('SELECT access_token, refresh_token FROM oauth_tokens WHERE user_id = ?', [user.id]);
    return row && { access_token: decrypt(row.access_token), refresh_token: decrypt(row.refresh_token) };
  };

  const saveAccountTokens = async (identity: TwitchIdentity, { access_token, refresh_token }: Tokens): Promise<TwitchUser> => {
    const user = await users.ensureUser(identity.user_id, identity.login);
    await run(`
      INSERT INTO oauth_tokens (user_id, access_token, refresh_token) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        access_token = excluded.access_token,
        refresh_token = excluded.refresh_token
    `, [user.id, encrypt(access_token), encrypt(refresh_token)]);
    return user;
  };

  const deleteAccountTokens = async (twitchId: string): Promise<boolean> => {
    const user = await users.getUserByTwitchId(twitchId);
    if (!user) return false;
    const { changes } = await run('DELETE FROM oauth_tokens WHERE user_id = ?', [user.id]);
    return changes > 0;
  };

  return {
    loadAccountTokens,
    saveAccountTokens,
    deleteAccountTokens,
  };
};
