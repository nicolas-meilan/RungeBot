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
  const { kysely } = db;

  const loadAccountTokens = async (twitchId: string): Promise<Tokens | undefined> => {
    const user = await users.getUserByTwitchId(twitchId);
    if (!user) return undefined;
    const row = await kysely.selectFrom('oauth_tokens')
      .select(['access_token', 'refresh_token'])
      .where('user_id', '=', user.id)
      .executeTakeFirst();
    return row && { access_token: decrypt(row.access_token), refresh_token: decrypt(row.refresh_token) };
  };

  const saveAccountTokens = async (identity: TwitchIdentity, { access_token, refresh_token }: Tokens): Promise<TwitchUser> => {
    const user = await users.ensureUser(identity.user_id, identity.login);
    await kysely.insertInto('oauth_tokens')
      .values({ user_id: user.id, access_token: encrypt(access_token), refresh_token: encrypt(refresh_token) })
      .onConflict((conflict) => conflict.column('user_id').doUpdateSet((eb) => ({
        access_token: eb.ref('excluded.access_token'),
        refresh_token: eb.ref('excluded.refresh_token'),
      })))
      .execute();
    return user;
  };

  const deleteAccountTokens = async (twitchId: string): Promise<boolean> => {
    const user = await users.getUserByTwitchId(twitchId);
    if (!user) return false;
    const { numDeletedRows } = await kysely.deleteFrom('oauth_tokens').where('user_id', '=', user.id).executeTakeFirst();
    return numDeletedRows > 0;
  };

  return {
    loadAccountTokens,
    saveAccountTokens,
    deleteAccountTokens,
  };
};
