import fs from 'fs';
import { openDatabase } from '@twitch-bot/db';
import { resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '@twitch-bot/core/utils/twitchUsername';
import { migrateDatabase } from '@twitch-bot/db/migrate';
import { createRepositories } from '@twitch-bot/db/repositories';
import { createServices } from '@twitch-bot/core/useCases/index';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import type { TwitchUser } from '@twitch-bot/core/domain/accounts';
import { openLoginSession } from './accountLogin';

const USAGE = "Usage: yarn import <twitch-username> <file.json>, or yarn import:force <twitch-username> <file.json> to replace all of the user's data with the file.";

/** Logs a new broadcaster in and creates their channel. */
const loginBroadcaster = async (repos: Repositories, username: string): Promise<TwitchUser> => {
  const logins = await openLoginSession(repos);
  try {
    return (await logins.ensureBroadcaster(username)).account;
  } finally {
    await logins.close();
  }
};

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
    const user = await channels.findAccount(username) ?? await loginBroadcaster(repos, username);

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
