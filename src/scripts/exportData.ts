import fs from 'fs';
import path from 'path';
import { openDatabase } from '../db';
import { getBackupDir } from '../config/paths';
import { resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { initializeDatabase } from '../db/schema';
import { createRepositories } from '../db/repositories';

const USAGE = 'Usage: yarn export <twitch-username> [file.json]. Without a file, backup/<twitch-username>.json is written.';

const exportData = async () => {
  const [usernameArgument, fileArgument, ...rest] = process.argv.slice(2);
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || rest.length > 0) throw new Error(USAGE);
  const filePath = fileArgument
    ? resolveUserPath(fileArgument)
    : path.join(getBackupDir(), `${username}.json`);

  const db = await openDatabase();
  try {
    await initializeDatabase(db);
    const repos = createRepositories(db);
    await repos.chatCommands.initializeChatCommandPermissions();
    const user = await repos.users.getUserByUsername(username);
    if (!user) throw new Error(`User "${username}" is not in the database.`);

    const data = await repos.dataTransfer.exportUserData(user.id);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`Exported ${data.commands.length} commands, ${data.events.length} events, ${data.timers.length} timers, and ${data.lists.length} lists to ${filePath}.`);
  } finally {
    await db.close();
  }
};

exportData().catch((error: unknown) => {
  console.error('Export failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
