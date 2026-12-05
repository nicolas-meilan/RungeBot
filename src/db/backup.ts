import fs from 'fs';
import path from 'path';
import { sql } from 'kysely';
import type { Database } from './database';

const pad = (value: number): string => String(value).padStart(2, '0');

/** database-YYYYMMDD-HHmmss[-label].db, in local time. */
export const backupFileName = (date: Date, label?: string): string => (
  `database-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  + `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  + `${label ? `-${label}` : ''}.db`
);

/**
 * Writes a consistent copy of the database (VACUUM INTO works while the bot is running). Never
 * overwrites a file. Holds every channel's encrypted data: only readable with the same ENCRYPTION_KEY.
 */
export const writeBackup = async (db: Database, filePath: string): Promise<void> => {
  if (fs.existsSync(filePath)) throw new Error(`${filePath} already exists.`);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  await sql`VACUUM INTO ${filePath}`.execute(db.kysely);
};
