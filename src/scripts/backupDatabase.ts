import fs from 'fs';
import path from 'path';
import db from '../db';
import { closeDatabase, DEFAULT_BACKUP_DIRECTORY, defaultBackupFileName, resolveUserPath } from './dataTransferScript';

const USAGE = 'Usage: yarn backup [file.db]. Without a file, backup/database-<date>-<time>.db is written.';

const run = (query: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  db.run(query, params, (error) => (error ? reject(error) : resolve()));
});

const backupDatabase = async () => {
  const [fileArgument, ...rest] = process.argv.slice(2);
  try {
    if (rest.length > 0) throw new Error(USAGE);
    const filePath = fileArgument
      ? resolveUserPath(fileArgument)
      : path.join(DEFAULT_BACKUP_DIRECTORY, defaultBackupFileName(new Date()));
    if (fs.existsSync(filePath)) throw new Error(`${filePath} already exists.`);

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    // VACUUM INTO writes a consistent snapshot, even while the bot is running.
    await run('VACUUM INTO ?', [filePath]);
    console.log(`Database backed up to ${filePath}.`);
  } finally {
    await closeDatabase(db);
  }
};

backupDatabase().catch((error: unknown) => {
  console.error('Backup failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
