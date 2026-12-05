import fs from 'fs';
import { sql } from 'kysely';
import path from 'path';
import { openDatabase } from '../db';
import { getBackupDir } from '../config/paths';
import { defaultBackupFileName, resolveUserPath } from './dataTransferScript';

const USAGE = 'Usage: yarn backup [file.db]. Without a file, backup/database-<date>-<time>.db is written.';

const backupDatabase = async () => {
  const [fileArgument, ...rest] = process.argv.slice(2);
  if (rest.length > 0) throw new Error(USAGE);
  const filePath = fileArgument
    ? resolveUserPath(fileArgument)
    : path.join(getBackupDir(), defaultBackupFileName(new Date()));
  if (fs.existsSync(filePath)) throw new Error(`${filePath} already exists.`);

  const db = await openDatabase();
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    // VACUUM INTO writes a consistent snapshot, even while the bot is running.
    await sql`VACUUM INTO ${filePath}`.execute(db.kysely);
    console.log(`Database backed up to ${filePath}.`);
  } finally {
    await db.close();
  }
};

backupDatabase().catch((error: unknown) => {
  console.error('Backup failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
