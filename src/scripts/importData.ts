import fs from 'fs';
import { openDatabase } from '../db';
import { resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { migrateDatabase } from '../db/migrate';
import { createRepositories } from '../db/repositories';
import { createServices } from '../useCases';
import { ensureBroadcasterLogin } from '../services/twitch/auth';

const USAGE = "Usage: yarn import <twitch-username> <file.json>, or yarn import:force <twitch-username> <file.json> to replace all of the user's data with the file.";

const importData = async () => {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const [usernameArgument, fileArgument, ...rest] = args.filter((argument) => argument !== '--force');
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || !fileArgument || rest.length > 0) throw new Error(USAGE);
  const filePath = resolveUserPath(fileArgument);

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const repos = createRepositories(db);
    const { channels } = createServices(repos);
    await repos.chatCommands.initializeChatCommandPermissions();
    // The whole file is validated before the database is touched.
    const data = channels.parseExportedData(JSON.parse(fs.readFileSync(filePath, 'utf8')));

    // A new user needs a Twitch login to resolve the account ID.
    const user = await channels.findAccount(username) ?? await ensureBroadcasterLogin(repos, username);

    const summary = await channels.importData(user.id, data, force);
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
