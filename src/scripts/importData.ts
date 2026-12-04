import dotenv from 'dotenv';
dotenv.config();

import fs from 'fs';
import db from '../db';
import { closeDatabase, resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

const USAGE = "Usage: yarn import <twitch-username> <file.json>, or yarn import:force <twitch-username> <file.json> to replace all of the user's data with the file.";

const importData = async () => {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const [usernameArgument, fileArgument, ...rest] = args.filter((argument) => argument !== '--force');
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || !fileArgument || rest.length > 0) throw new Error(USAGE);
  process.env.BROADCAST_USERNAME = username;
  const filePath = resolveUserPath(fileArgument);

  try {
    const { initializeDatabase } = await import('../db/schema');
    const { initializeChatCommandPermissions } = await import('../db/chatCommands');
    const { getUserByUsername } = await import('../db/users');
    const { importUserData, parseExportedData } = await import('../db/dataTransfer');
    await initializeDatabase();
    await initializeChatCommandPermissions();
    // The whole file is validated before the database is touched.
    const data = parseExportedData(JSON.parse(fs.readFileSync(filePath, 'utf8')));

    let user = await getUserByUsername(username);
    if (!user) {
      // A new user needs a Twitch login to resolve the account ID.
      const { initializeBroadcastSession } = await import('../services/twitch/auth');
      await initializeBroadcastSession();
      user = await getUserByUsername(username);
      if (!user) throw new Error(`Could not resolve the Twitch account of "${username}".`);
    }

    const summary = await importUserData(user.id, data, force);
    console.log(`${force ? 'Forced import' : 'Import'} for ${username} finished:`);
    for (const [section, { added, skipped }] of Object.entries(summary)) {
      console.log(`  ${section}: ${added} added${skipped ? `, ${skipped} already existed` : ''}`);
    }
  } finally {
    await closeDatabase(db);
  }
};

importData().catch((error: unknown) => {
  console.error('Import failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
