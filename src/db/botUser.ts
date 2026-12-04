import db from './index';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

/** The account the bot chats with. There is a single row, filled from the bot's OAuth token. */
export type BotUser = {
  twitchId: string;
  username: string;
  twitchUsername: string;
};

type BotUserRow = { twitch_id: string; username: string; twitch_username: string };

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

export const getBotUser = async (): Promise<BotUser | undefined> => {
  const row = await get<BotUserRow>('SELECT twitch_id, username, twitch_username FROM bot_user WHERE id = 1');
  return row && {
    twitchId: row.twitch_id,
    username: row.username,
    twitchUsername: row.twitch_username,
  };
};

/** Stores the bot's Twitch identity. username and twitch_username both receive the Twitch login for now. */
export const saveBotUser = async (twitchId: string, username: string): Promise<BotUser> => {
  const normalizedUsername = normalizeTwitchUsername(username) || '';
  if (!twitchId.trim() || !normalizedUsername) {
    throw new Error('A Twitch user ID and username are required.');
  }

  await run(`
    INSERT INTO bot_user (id, twitch_id, username, twitch_username) VALUES (1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      twitch_id = excluded.twitch_id,
      username = excluded.username,
      twitch_username = excluded.twitch_username
  `, [twitchId.trim(), normalizedUsername, normalizedUsername]);

  return { twitchId: twitchId.trim(), username: normalizedUsername, twitchUsername: normalizedUsername };
};
