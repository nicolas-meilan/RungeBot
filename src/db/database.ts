import sqlite3 from 'sqlite3';

export type RunResult = { changes: number; lastID: number };

/**
 * Promise access to one SQLite connection. Repositories receive it from whoever opened it; no module
 * opens a connection when it is imported.
 */
export interface Database {
  run: (query: string, params?: unknown[]) => Promise<RunResult>;
  get: <T>(query: string, params?: unknown[]) => Promise<T | undefined>;
  all: <T>(query: string, params?: unknown[]) => Promise<T[]>;
  close: () => Promise<void>;
}

/** Wraps an open sqlite3 connection. */
export const wrapDatabase = (connection: sqlite3.Database): Database => ({
  run: (query, params = []) => new Promise((resolve, reject) => {
    connection.run(query, params, function onRun(error) {
      if (error) reject(error);
      else resolve({ changes: this.changes, lastID: this.lastID });
    });
  }),
  get: <T>(query: string, params: unknown[] = []) => new Promise<T | undefined>((resolve, reject) => {
    connection.get<T>(query, params, (error, row) => (error ? reject(error) : resolve(row)));
  }),
  all: <T>(query: string, params: unknown[] = []) => new Promise<T[]>((resolve, reject) => {
    connection.all<T>(query, params, (error, rows) => (error ? reject(error) : resolve(rows)));
  }),
  close: () => new Promise((resolve, reject) => {
    connection.close((error) => (error ? reject(error) : resolve()));
  }),
});

/** Opens (and creates, when missing) a SQLite database with foreign keys on. */
export const openSqliteDatabase = async (file: string): Promise<Database> => {
  const connection = await new Promise<sqlite3.Database>((resolve, reject) => {
    const opened = new sqlite3.Database(file, (error) => (error ? reject(error) : resolve(opened)));
  });
  const db = wrapDatabase(connection);
  try {
    await db.run('PRAGMA foreign_keys = ON');
  } catch (error) {
    await db.close();
    throw error;
  }
  return db;
};
