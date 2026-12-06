import type { Database } from '@twitch-bot/db/database';

// Kept on globalThis: vi.resetModules() does not re-run the db mock, so the mock forwards to this.
type TestDatabaseGlobal = typeof globalThis & { __twitchBotTestDatabase?: Database };

const store = globalThis as TestDatabaseGlobal;

/** Replaces the test database with a new, empty in-memory one. */
export const openTestDatabase = async (): Promise<Database> => {
  const previous = store.__twitchBotTestDatabase;
  store.__twitchBotTestDatabase = undefined;
  if (previous) await previous.close().catch(() => undefined);
  const { openSqliteDatabase } = await import('@twitch-bot/db/database');
  const db = await openSqliteDatabase(':memory:');
  store.__twitchBotTestDatabase = db;
  return db;
};

/** The database that openDatabase() returns in tests. */
export const getTestDatabase = (): Database => {
  if (!store.__twitchBotTestDatabase) throw new Error('Open the test database first (bootApp or bootSchemaOnly).');
  return store.__twitchBotTestDatabase;
};
