import { normalizeTwitchUsername } from '../utils/twitchUsername';
import type { Database } from './database';

export type TwitchUser = {
  id: number;
  twitchId: string;
  username: string;
  twitchUsername: string;
};

type UserRow = { id: number; twitch_id: string; username: string; twitch_username: string };

const USER_COLUMNS = ['id', 'twitch_id', 'username', 'twitch_username'] as const;

const mapUser = (row: UserRow | undefined): TwitchUser | undefined => (
  row && {
    id: row.id,
    twitchId: row.twitch_id,
    username: row.username,
    twitchUsername: row.twitch_username,
  }
);

/** User accounts, created from their Twitch identity. */
export interface UserRepository {
  getUserByTwitchId: (twitchId: string) => Promise<TwitchUser | undefined>;
  getUserByUsername: (username: string) => Promise<TwitchUser | undefined>;
  ensureUser: (twitchId: string, username: string) => Promise<TwitchUser>;
}

export const createUserRepository = (db: Database): UserRepository => {
  const { kysely } = db;

  const getUserByTwitchId = async (twitchId: string): Promise<TwitchUser | undefined> => mapUser(
    await kysely.selectFrom('user').select(USER_COLUMNS).where('twitch_id', '=', twitchId).executeTakeFirst(),
  );

  // username is COLLATE NOCASE in the schema, so the comparison ignores case.
  const getUserByUsername = async (username: string): Promise<TwitchUser | undefined> => {
    const normalizedUsername = normalizeTwitchUsername(username);
    if (!normalizedUsername) return undefined;
    return mapUser(
      await kysely.selectFrom('user').select(USER_COLUMNS).where('username', '=', normalizedUsername).executeTakeFirst(),
    );
  };

  /**
   * Creates or updates a user from their Twitch identity. Accounts only log in with Twitch for now,
   * so username and twitch_username both receive the Twitch login.
   */
  const ensureUser = async (twitchId: string, username: string): Promise<TwitchUser> => {
    const normalizedUsername = normalizeTwitchUsername(username) || '';
    if (!twitchId.trim() || !normalizedUsername) {
      throw new Error('A Twitch user ID and username are required.');
    }

    await kysely.insertInto('user')
      .values({ twitch_id: twitchId.trim(), username: normalizedUsername, twitch_username: normalizedUsername })
      .onConflict((conflict) => conflict.column('twitch_id').doUpdateSet((eb) => ({
        username: eb.ref('excluded.username'),
        twitch_username: eb.ref('excluded.twitch_username'),
      })))
      .execute();

    const user = await getUserByTwitchId(twitchId.trim());
    if (!user) throw new Error('Twitch user could not be loaded after saving.');
    return user;
  };

  return {
    getUserByTwitchId,
    getUserByUsername,
    ensureUser,
  };
};
