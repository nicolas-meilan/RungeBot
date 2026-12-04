import fs from 'fs';
import { openDatabase } from '../db';
import { resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { setBroadcasterUsername } from '../config/activeChannel';
import { initializeDatabase } from '../db/schema';
import { createRepositories } from '../db/repositories';
import { initializeBroadcastSession } from '../services/twitch/auth';

const USAGE = "Usage: yarn import <twitch-username> <file.json>, or yarn import:force <twitch-username> <file.json> to replace all of the user's data with the file.";

const importData = async () => {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const [usernameArgument, fileArgument, ...rest] = args.filter((argument) => argument !== '--force');
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || !fileArgument || rest.length > 0) throw new Error(USAGE);
  setBroadcasterUsername(username);
  const filePath = resolveUserPath(fileArgument);

  const db = await openDatabase();
  try {
    await initializeDatabase(db);
    const repos = createRepositories(db);
    await repos.chatCommands.initializeChatCommandPermissions();
    // The whole file is validated before the database is touched.
    const data = repos.dataTransfer.parseExportedData(JSON.parse(fs.readFileSync(filePath, 'utf8')));

    let user = await repos.users.getUserByUsername(username);
    if (!user) {
      // A new user needs a Twitch login to resolve the account ID.
      await initializeBroadcastSession(repos);
      user = await repos.users.getUserByUsername(username);
      if (!user) throw new Error(`Could not resolve the Twitch account of "${username}".`);
    }

    const summary = await repos.dataTransfer.importUserData(user.id, data, force);
    console.log(`${force ? 'Forced import' : 'Import'} for ${username} finished:`);
    for (const [section, { added, skipped }] of Object.entries(summary)) {
      console.log(`  ${section}: ${added} added${skipped ? `, ${skipped} already existed` : ''}`);
    }
  } finally {
    await db.close();
  }
};

importData().catch((error: unknown) => {
  console.error('Import failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
