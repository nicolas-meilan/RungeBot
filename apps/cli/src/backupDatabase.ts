import fs from 'fs';
import path from 'path';
import { openDatabase } from '@twitch-bot/db';
import { backupFileName, writeBackup } from '@twitch-bot/db/backup';
import { getBackupDir } from '@twitch-bot/config/paths';
import { resolveUserPath } from './dataTransferScript';

const USAGE = 'Usage: yarn backup [file.db]. Without a file, backup/database-<date>-<time>.db is written.';

const backupDatabase = async () => {
  const [fileArgument, ...rest] = process.argv.slice(2);
  if (rest.length > 0) throw new Error(USAGE);
  const filePath = fileArgument
    ? resolveUserPath(fileArgument)
    : path.join(getBackupDir(), backupFileName(new Date()));
  if (fs.existsSync(filePath)) throw new Error(`${filePath} already exists.`);

  // Copies the database as it is, without migrating it.
  const db = await openDatabase();
  try {
    await writeBackup(db, filePath);
    console.log(`Database backed up to ${filePath}.`);
  } finally {
    await db.close();
  }
};

backupDatabase().catch((error: unknown) => {
  console.error('Backup failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
