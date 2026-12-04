import sqlite3 from 'sqlite3';

// Kept on globalThis: vi.resetModules() does not re-run the db mock, so the mock forwards to this.
type TestDatabaseGlobal = typeof globalThis & { __twitchBotTestDatabase?: sqlite3.Database };

const store = globalThis as TestDatabaseGlobal;

export const openTestDatabase = async (): Promise<sqlite3.Database> => {
  const previous = store.__twitchBotTestDatabase;
  if (previous) {
    await new Promise<void>((resolve) => previous.close(() => resolve()));
  }
  const db = new sqlite3.Database(':memory:');
  await new Promise<void>((resolve, reject) => {
    db.run('PRAGMA foreign_keys = ON', (error) => (error ? reject(error) : resolve()));
  });
  store.__twitchBotTestDatabase = db;
  return db;
};

export const getTestDatabase = (): sqlite3.Database => {
  if (!store.__twitchBotTestDatabase) {
    store.__twitchBotTestDatabase = new sqlite3.Database(':memory:');
    store.__twitchBotTestDatabase.run('PRAGMA foreign_keys = ON');
  }
  return store.__twitchBotTestDatabase;
};

export const testDatabaseProxy = new Proxy({} as sqlite3.Database, {
  get: (_target, property) => {
    const db = getTestDatabase();
    const value = Reflect.get(db, property, db);
    return typeof value === 'function' ? value.bind(db) : value;
  },
});
