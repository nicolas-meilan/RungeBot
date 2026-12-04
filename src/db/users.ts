import db from './index';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

export type TwitchUser = {
  id: number;
  twitchId: string;
  username: string;
  twitchUsername: string;
};

type UserRow = { id: number; twitch_id: string; username: string; twitch_username: string };

const USER_COLUMNS = 'id, twitch_id, username, twitch_username';

const run = (query: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  db.run(query, params, (error) => {
    if (error) {
      reject(error);
      return;
    }

    resolve();
  });
});

const get = <T>(query: string, params: unknown[] = []): Promise<T | undefined> => new Promise((resolve, reject) => {
  db.get<T>(query, params, (error, row) => {
    if (error) {
      reject(error);
      return;
    }

    resolve(row);
  });
});

const mapUser = (row: UserRow | undefined): TwitchUser | undefined => (
  row && {
    id: row.id,
    twitchId: row.twitch_id,
    username: row.username,
    twitchUsername: row.twitch_username,
  }
);

export const getUserByTwitchId = async (twitchId: string): Promise<TwitchUser | undefined> => mapUser(
  await get<UserRow>(`SELECT ${USER_COLUMNS} FROM "user" WHERE twitch_id = ?`, [twitchId]),
);

export const getUserByUsername = async (username: string): Promise<TwitchUser | undefined> => {
  const normalizedUsername = normalizeTwitchUsername(username);
  if (!normalizedUsername) return undefined;
  return mapUser(await get<UserRow>(
    `SELECT ${USER_COLUMNS} FROM "user" WHERE username = ? COLLATE NOCASE`,
    [normalizedUsername],
  ));
};

/**
 * Creates or updates a user from their Twitch identity. Accounts only log in with Twitch for now,
 * so username and twitch_username both receive the Twitch login.
 */
export const ensureUser = async (twitchId: string, username: string): Promise<TwitchUser> => {
  const normalizedUsername = normalizeTwitchUsername(username) || '';
  if (!twitchId.trim() || !normalizedUsername) {
    throw new Error('A Twitch user ID and username are required.');
  }

  await run(`
    INSERT INTO "user" (twitch_id, username, twitch_username) VALUES (?, ?, ?)
    ON CONFLICT(twitch_id) DO UPDATE SET
      username = excluded.username,
      twitch_username = excluded.twitch_username
  `, [twitchId.trim(), normalizedUsername, normalizedUsername]);

  const user = await getUserByTwitchId(twitchId.trim());
  if (!user) throw new Error('Twitch user could not be loaded after saving.');
  return user;
};
