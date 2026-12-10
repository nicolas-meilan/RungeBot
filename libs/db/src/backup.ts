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

/** Backups written with this label, oldest first (their names sort by date). */
const labeledBackups = (dir: string, label: string): string[] => {
  const pattern = new RegExp(`^database-\\d{8}-\\d{6}-${label}\\.db$`);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => pattern.test(name)).sort();
};

/** Deletes the oldest backups with `label` in `dir` until `keep` are left. Others are never touched. Returns the deleted files. */
export const pruneBackups = (dir: string, label: string, keep: number): string[] => {
  const files = labeledBackups(dir, label);
  const deleted = files.slice(0, Math.max(0, files.length - keep)).map((name) => path.join(dir, name));
  for (const file of deleted) fs.rmSync(file, { force: true });
  return deleted;
};
