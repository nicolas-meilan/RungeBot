import { decrypt, encrypt } from './encryption';
import type { Database } from './database';
import type { UserVariableRepository } from '@twitch-bot/core/domain/ports';

export const createUserVariableRepository = (db: Database): UserVariableRepository => {
  const { kysely } = db;

  const setUserVariable = async (channelId: number, name: string, value: string): Promise<void> => {
    await kysely.insertInto('user_variable')
      .values({ user_id: channelId, name, value: encrypt(value) })
      .onConflict((conflict) => conflict.columns(['user_id', 'name']).doUpdateSet((eb) => ({ value: eb.ref('excluded.value') })))
      .execute();
  };

  /** Removes a user variable; returns false when it did not exist. */
  const removeUserVariable = async (channelId: number, name: string): Promise<boolean> => {
    const { numDeletedRows } = await kysely.deleteFrom('user_variable')
      .where('user_id', '=', channelId)
      .where('name', '=', name)
      .executeTakeFirst();
    return numDeletedRows > 0;
  };

  /** Names only: values are secrets and are never listed. */
  const getUserVariableNames = async (channelId: number): Promise<string[]> => (
    (await kysely.selectFrom('user_variable').select('name').where('user_id', '=', channelId).orderBy('name').execute())
      .map(({ name }) => name)
  );

  const getUserVariableValue = async (channelId: number, name: string): Promise<string | undefined> => {
    const row = await kysely.selectFrom('user_variable')
      .select('value')
      .where('user_id', '=', channelId)
      .where('name', '=', name)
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
