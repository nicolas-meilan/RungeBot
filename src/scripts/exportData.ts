import dotenv from 'dotenv';
dotenv.config();

import fs from 'fs';
import path from 'path';
import db from '../db';
import { closeDatabase, resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

const USAGE = 'Usage: yarn export <twitch-username> [file.json]. Without a file, exports/<twitch-username>.json is written.';
// Exports are channel data, not code: they go to a git-ignored folder at the project root.
const DEFAULT_EXPORT_DIRECTORY = path.resolve(__dirname, '../../exports');

const exportData = async () => {
  const [usernameArgument, fileArgument, ...rest] = process.argv.slice(2);
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || rest.length > 0) throw new Error(USAGE);
  const filePath = fileArgument
    ? resolveUserPath(fileArgument)
    : path.join(DEFAULT_EXPORT_DIRECTORY, `${username}.json`);

  try {
    const { initializeDatabase } = await import('../db/schema');
    const { initializeChatCommandPermissions } = await import('../db/chatCommands');
    const { getUserByUsername } = await import('../db/users');
    const { exportUserData } = await import('../db/dataTransfer');
    await initializeDatabase();
    await initializeChatCommandPermissions();
    const user = await getUserByUsername(username);
    if (!user) throw new Error(`User "${username}" is not in the database.`);

    const data = await exportUserData(user.id);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
    console.log(`Exported ${data.commands.length} commands, ${data.events.length} events, ${data.timers.length} timers, and ${data.lists.length} lists to ${filePath}.`);
  } finally {
    await closeDatabase(db);
  }
};

exportData().catch((error: unknown) => {
  console.error('Export failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
