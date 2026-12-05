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
  const { kysely } = db;

  /** Creates or replaces a user variable and returns its stored name. */
  const setUserVariable = async (userId: number, rawName: string, rawValue: string): Promise<string> => {
    const name = normalizeUserVariableName(rawName);
    const value = normalizeUserVariableValue(rawValue);
    await kysely.insertInto('user_variable')
      .values({ user_id: userId, name, value: encrypt(value) })
      .onConflict((conflict) => conflict.columns(['user_id', 'name']).doUpdateSet((eb) => ({ value: eb.ref('excluded.value') })))
      .execute();
    return name;
  };

  /** Removes a user variable; returns false when it did not exist. */
  const removeUserVariable = async (userId: number, rawName: string): Promise<boolean> => {
    const { numDeletedRows } = await kysely.deleteFrom('user_variable')
      .where('user_id', '=', userId)
      .where('name', '=', normalizeUserVariableName(rawName))
      .executeTakeFirst();
    return numDeletedRows > 0;
  };

  /** Names only: values are secrets and are never listed. */
  const getUserVariableNames = async (userId: number): Promise<string[]> => (
    (await kysely.selectFrom('user_variable').select('name').where('user_id', '=', userId).orderBy('name').execute())
      .map(({ name }) => name)
  );

  const getUserVariableValue = async (twitchId: string, name: string): Promise<string | undefined> => {
    const row = await kysely.selectFrom('user_variable as variables')
      .innerJoin('user as users', 'users.id', 'variables.user_id')
      .select('variables.value')
      .where('users.twitch_id', '=', twitchId)
      .where('variables.name', '=', name)
      .executeTakeFirst();
    return row ? decrypt(row.value) : undefined;
  };

  return {
    setUserVariable,
    removeUserVariable,
    getUserVariableNames,
    getUserVariableValue,
  };
};
