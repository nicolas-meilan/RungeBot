import { vi } from 'vitest';
import { getTestDatabase, openTestDatabase } from '../setup/testDatabase';

export const OWNER_USERNAME = 'streamer';
export const BOT_ID = '2002';
export const BOT_USERNAME = 'botty';

/** Stores the broadcaster and bot accounts, as a Twitch login would, and loads them. */
export const seedTwitchAccounts = async () => {
  // Scripts under test assign BROADCAST_USERNAME directly, so it is reset to the seeded broadcaster.
  vi.stubEnv('BROADCAST_USERNAME', OWNER_USERNAME);
  const { ensureUser } = await import('../../src/db/users');
  const { saveBotUser } = await import('../../src/db/botUser');
  const { loadTwitchAccounts } = await import('../../src/services/twitch/accounts');
  await ensureUser(OWNER_ID, OWNER_USERNAME);
  await saveBotUser(BOT_ID, BOT_USERNAME);
  await loadTwitchAccounts();
};

export const bootApp = async () => {
  vi.resetModules();
  await openTestDatabase();
  const { initializeDatabase } = await import('../../src/db/schema');
  await initializeDatabase();
  await seedTwitchAccounts();
  const chatCommands = await import('../../src/db/chatCommands');
  await chatCommands.initializeChatCommandRuntime();
  return { chatCommands };
};

export const bootSchemaOnly = async () => {
  vi.resetModules();
  await openTestDatabase();
  const { initializeDatabase } = await import('../../src/db/schema');
  await initializeDatabase();
};

export const query = <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> => (
  new Promise((resolve, reject) => {
    getTestDatabase().all<T>(sql, params, (error, rows) => (error ? reject(error) : resolve(rows)));
  })
);

export const execute = (sql: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  getTestDatabase().run(sql, params, (error) => (error ? reject(error) : resolve()));
});

export const OWNER_ID = '1001';
