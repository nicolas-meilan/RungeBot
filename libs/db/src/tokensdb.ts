import { decrypt, encrypt } from './encryption';
import type { Tokens, TwitchIdentity, TwitchUser } from '@runge-bot/core/domain/accounts';
import type { TokenRepository, UserRepository } from '@runge-bot/core/domain/ports';
import type { Database } from './database';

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

  const deleteAccountTokens = async (twitchId: string, onlyIfRefreshToken?: string): Promise<boolean> => {
    const user = await users.getUserByTwitchId(twitchId);
    if (!user) return false;
    if (onlyIfRefreshToken === undefined) {
      const { numDeletedRows } = await kysely.deleteFrom('oauth_tokens').where('user_id', '=', user.id).executeTakeFirst();
      return numDeletedRows > 0;
    }
    // Read and delete in one transaction, so tokens a login stores in between are never deleted.
    return db.transaction(async (trx) => {
      const row = await trx.selectFrom('oauth_tokens').select('refresh_token').where('user_id', '=', user.id).executeTakeFirst();
      if (!row || decrypt(row.refresh_token) !== onlyIfRefreshToken) return false;
      await trx.deleteFrom('oauth_tokens').where('user_id', '=', user.id).execute();
      return true;
    });
  };

  return {
    loadAccountTokens,
    saveAccountTokens,
    deleteAccountTokens,
  };
};
