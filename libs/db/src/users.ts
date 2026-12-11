import { randomBytes, randomUUID } from 'crypto';
import { normalizeTwitchUsername } from '@runge-bot/core/utils/twitchUsername';
import type { Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';
import type { AccountProfile, SetUsernameResult, TwitchUser } from '@runge-bot/core/domain/accounts';
import type { UserRepository } from '@runge-bot/core/domain/ports';

type UserRow = { id: number; public_id: string; twitch_id: string; username: string; twitch_username: string };

const USER_COLUMNS = ['id', 'public_id', 'twitch_id', 'username', 'twitch_username'] as const;

/** Tries this many random generic usernames before giving up (each is 32 random bits). */
const GENERIC_USERNAME_ATTEMPTS = 5;

/** The username a new account gets until the person chooses one. */
export const createGenericUsername = (): string => `user_${randomBytes(4).toString('hex')}`;

const mapUser = (row: UserRow | undefined): TwitchUser | undefined => (
  row && {
    id: row.id,
    publicId: row.public_id,
    twitchId: row.twitch_id,
    username: row.username,
    twitchUsername: row.twitch_username,
  }
);

/** The user repository as libs/db uses it: `query` runs ensureUser inside a transaction (Database.transaction). */
export interface DbUserRepository extends UserRepository {
  ensureUser: (twitchId: string, twitchUsername: string, query?: Kysely<Tables>) => Promise<TwitchUser>;
}

export const createUserRepository = (db: Database): DbUserRepository => {
  const { kysely } = db;

  const getUserByTwitchId = async (twitchId: string, query: Kysely<Tables> = kysely): Promise<TwitchUser | undefined> => mapUser(
    await query.selectFrom('user').select(USER_COLUMNS).where('twitch_id', '=', twitchId).executeTakeFirst(),
  );

  // Twitch logins are stored in lowercase (the schema checks it), and the input is normalized the same way.
  const getUserByTwitchUsername = async (twitchUsername: string): Promise<TwitchUser | undefined> => {
    const normalized = normalizeTwitchUsername(twitchUsername);
    if (!normalized) return undefined;
    return mapUser(
      await kysely.selectFrom('user').select(USER_COLUMNS).where('twitch_username', '=', normalized).executeTakeFirst(),
    );
  };

  const isUsernameTaken = async (username: string, query: Kysely<Tables>): Promise<boolean> => (
    !!(await query.selectFrom('user').select('id').where('username', '=', username).executeTakeFirst())
  );

  const pickGenericUsername = async (query: Kysely<Tables>): Promise<string> => {
    for (let attempt = 0; attempt < GENERIC_USERNAME_ATTEMPTS; attempt++) {
      const candidate = createGenericUsername();
      if (!(await isUsernameTaken(candidate, query))) return candidate;
    }
    throw new Error('Could not pick a free username for a new account.');
  };

  /**
   * Creates or updates a user from their Twitch identity. A new account gets a generic username that
   * the person changes later; an existing one only gets its Twitch login updated, so the username
   * they chose stays.
   */
  const ensureUser = async (twitchId: string, twitchUsername: string, query: Kysely<Tables> = kysely): Promise<TwitchUser> => {
    const id = twitchId.trim();
    const login = normalizeTwitchUsername(twitchUsername) || '';
    if (!id || !login) {
      throw new Error('A Twitch user ID and username are required.');
    }

    const existing = await getUserByTwitchId(id, query);
    if (existing) {
      if (existing.twitchUsername === login) return existing;
      await query.updateTable('user').set({ twitch_username: login }).where('id', '=', existing.id).execute();
    } else {
      await query.insertInto('user')
        .values({ public_id: randomUUID(), telemetry_id: randomUUID(), twitch_id: id, username: await pickGenericUsername(query), twitch_username: login, username_chosen: 0 })
        // Another caller may have created it in between: then only its Twitch login is refreshed.
        .onConflict((conflict) => conflict.column('twitch_id').doUpdateSet((eb) => ({
          twitch_username: eb.ref('excluded.twitch_username'),
        })))
        .execute();
    }

    const user = await getUserByTwitchId(id, query);
    if (!user) throw new Error('Twitch user could not be loaded after saving.');
    return user;
  };

  const getProfile = async (userId: number): Promise<AccountProfile | undefined> => {
    const row = await kysely.selectFrom('user').select(['username', 'username_chosen']).where('id', '=', userId).executeTakeFirst();
    return row && { username: row.username, usernameChosen: row.username_chosen === 1 };
  };

  const getPublicId = async (userId: number): Promise<string | undefined> => {
    const row = await kysely.selectFrom('user').select('public_id').where('id', '=', userId).executeTakeFirst();
    return row?.public_id;
  };

  const setUsername = async (userId: number, username: string): Promise<SetUsernameResult> => {
    const owner = await kysely.selectFrom('user').select('id').where('username', '=', username).executeTakeFirst();
    if (owner && owner.id !== userId) return 'taken';
    const result = await kysely.updateTable('user')
      .set({ username, username_chosen: 1 })
      .where('id', '=', userId)
      .executeTakeFirst();
    return result.numUpdatedRows ? 'updated' : 'missing';
  };

  return {
    getUserByTwitchId: (twitchId) => getUserByTwitchId(twitchId),
    getUserByTwitchUsername,
    ensureUser,
    getProfile,
    getPublicId,
    setUsername,
  };
};
