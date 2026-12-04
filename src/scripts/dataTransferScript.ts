import path from 'path';
import type { Database } from 'sqlite3';

// Exports and database backups hold channel data (and encrypted tokens): they go to a git-ignored folder.
export const DEFAULT_BACKUP_DIRECTORY = path.resolve(__dirname, '../../backup');

const pad = (value: number): string => String(value).padStart(2, '0');

/** database-YYYYMMDD-HHmmss.db, in local time. */
export const defaultBackupFileName = (date: Date): string => (
  `database-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.db`
);

/** Resolves a path typed by the user against the directory where yarn was run. */
export const resolveUserPath = (filePath: string): string => (
  path.resolve(process.env.INIT_CWD || process.cwd(), filePath)
);

export const closeDatabase = (db: Database): Promise<void> => new Promise((resolve, reject) => {
  db.close((error) => (error ? reject(error) : resolve()));
});
