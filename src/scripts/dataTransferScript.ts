import path from 'path';
import type { Database } from 'sqlite3';

/** Resolves a path typed by the user against the directory where yarn was run. */
export const resolveUserPath = (filePath: string): string => (
  path.resolve(process.env.INIT_CWD || process.cwd(), filePath)
);

export const closeDatabase = (db: Database): Promise<void> => new Promise((resolve, reject) => {
  db.close((error) => (error ? reject(error) : resolve()));
});
