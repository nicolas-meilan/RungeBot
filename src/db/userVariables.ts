import { decrypt, encrypt } from '../utils/encryption';
import {
  normalizeUserVariableName,
  normalizeUserVariableValue,
} from '../configuration/chatCommandVariables';
import type { Database } from './database';

/** Encrypted per-broadcaster variables for command requests. */
export interface UserVariableRepository {
  setUserVariable: (userId: number, rawName: string, rawValue: string) => Promise<string>;
  removeUserVariable: (userId: number, rawName: string) => Promise<boolean>;
  getUserVariableNames: (userId: number) => Promise<string[]>;
  getUserVariableValue: (twitchId: string, name: string) => Promise<string | undefined>;
}

export const createUserVariableRepository = (db: Database): UserVariableRepository => {
  const { run, all } = db;

  /** Creates or replaces a user variable and returns its stored name. */
  const setUserVariable = async (userId: number, rawName: string, rawValue: string): Promise<string> => {
    const name = normalizeUserVariableName(rawName);
    const value = normalizeUserVariableValue(rawValue);
    await run(`
      INSERT INTO user_variable (user_id, name, value) VALUES (?, ?, ?)
      ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value
    `, [userId, name, encrypt(value)]);
    return name;
  };

  /** Removes a user variable; returns false when it did not exist. */
  const removeUserVariable = async (userId: number, rawName: string): Promise<boolean> => {
    const { changes } = await run(
      'DELETE FROM user_variable WHERE user_id = ? AND name = ?',
      [userId, normalizeUserVariableName(rawName)],
    );
    return changes > 0;
  };

  /** Names only: values are secrets and are never listed. */
  const getUserVariableNames = async (userId: number): Promise<string[]> => (
    (await all<{ name: string }>('SELECT name FROM user_variable WHERE user_id = ? ORDER BY name', [userId]))
      .map(({ name }) => name)
  );

  const getUserVariableValue = async (twitchId: string, name: string): Promise<string | undefined> => {
    const [row] = await all<{ value: string }>(`
      SELECT variables.value
      FROM user_variable AS variables
      JOIN "user" AS users ON users.id = variables.user_id
      WHERE users.twitch_id = ? AND variables.name = ?
    `, [twitchId, name]);
    return row ? decrypt(row.value) : undefined;
  };

  return {
    setUserVariable,
    removeUserVariable,
    getUserVariableNames,
    getUserVariableValue,
  };
};
