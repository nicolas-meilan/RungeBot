import { normalizeTwitchUsername } from '../utils/twitchUsername';
import type { Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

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
  /** `query` runs it inside a transaction (Database.transaction). */
  ensureUser: (twitchId: string, username: string, query?: Kysely<Tables>) => Promise<TwitchUser>;
}

export const createUserRepository = (db: Database): UserRepository => {
  const { kysely } = db;

  const getUserByTwitchId = async (twitchId: string, query: Kysely<Tables> = kysely): Promise<TwitchUser | undefined> => mapUser(
    await query.selectFrom('user').select(USER_COLUMNS).where('twitch_id', '=', twitchId).executeTakeFirst(),
  );

  // Usernames are stored in lowercase (the schema checks it), and the input is normalized the same way.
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
  const ensureUser = async (twitchId: string, username: string, query: Kysely<Tables> = kysely): Promise<TwitchUser> => {
    const normalizedUsername = normalizeTwitchUsername(username) || '';
    if (!twitchId.trim() || !normalizedUsername) {
      throw new Error('A Twitch user ID and username are required.');
    }

    await query.insertInto('user')
      .values({ twitch_id: twitchId.trim(), username: normalizedUsername, twitch_username: normalizedUsername })
      .onConflict((conflict) => conflict.column('twitch_id').doUpdateSet((eb) => ({
        username: eb.ref('excluded.username'),
        twitch_username: eb.ref('excluded.twitch_username'),
      })))
      .execute();

    const user = await getUserByTwitchId(twitchId.trim(), query);
    if (!user) throw new Error('Twitch user could not be loaded after saving.');
    return user;
  };

  return {
    getUserByTwitchId: (twitchId) => getUserByTwitchId(twitchId),
    getUserByUsername,
    ensureUser,
  };
};
