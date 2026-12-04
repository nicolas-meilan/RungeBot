import db from './index';
import { createEncryptionIv, decrypt, encrypt } from '../utils/encryption';
import {
  normalizeUserVariableName,
  normalizeUserVariableValue,
} from '../configuration/chatCommandVariables';

const run = (query: string, params: unknown[] = []): Promise<{ changes: number }> => new Promise((resolve, reject) => {
  db.run(query, params, function (error) {
    if (error) reject(error);
    else resolve({ changes: this.changes });
  });
});

const all = <T>(query: string, params: unknown[] = []): Promise<T[]> => new Promise((resolve, reject) => {
  db.all<T>(query, params, (error, rows) => (error ? reject(error) : resolve(rows)));
});

/** Creates or replaces a user variable and returns its stored name. */
export const setUserVariable = async (userId: number, rawName: string, rawValue: string): Promise<string> => {
  const name = normalizeUserVariableName(rawName);
  const value = normalizeUserVariableValue(rawValue);
  const iv = createEncryptionIv();
  await run(`
    INSERT INTO user_variable (user_id, name, value, iv) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value, iv = excluded.iv
  `, [userId, name, encrypt(value, iv), iv.toString('hex')]);
  return name;
};

/** Removes a user variable; returns false when it did not exist. */
export const removeUserVariable = async (userId: number, rawName: string): Promise<boolean> => {
  const { changes } = await run(
    'DELETE FROM user_variable WHERE user_id = ? AND name = ?',
    [userId, normalizeUserVariableName(rawName)],
  );
  return changes > 0;
};

/** Names only: values are secrets and are never listed. */
export const getUserVariableNames = async (userId: number): Promise<string[]> => (
  (await all<{ name: string }>('SELECT name FROM user_variable WHERE user_id = ? ORDER BY name', [userId]))
    .map(({ name }) => name)
);

export const getUserVariableValue = async (twitchId: string, name: string): Promise<string | undefined> => {
  const [row] = await all<{ value: string; iv: string }>(`
    SELECT variables.value, variables.iv
    FROM user_variable AS variables
    JOIN "user" AS users ON users.id = variables.user_id
    WHERE users.twitch_id = ? AND variables.name = ?
  `, [twitchId, name]);
  return row ? decrypt(row.value, row.iv) : undefined;
};
