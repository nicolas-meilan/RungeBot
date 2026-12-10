import fs from 'fs';
import { openDatabase } from '@runge-bot/db';
import { resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '@runge-bot/core/utils/twitchUsername';
import { migrateDatabase } from '@runge-bot/db/migrate';
import { createRepositories } from '@runge-bot/db/repositories';
import { createServices } from '@runge-bot/core/useCases/index';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { TwitchUser } from '@runge-bot/core/domain/accounts';
import { openLoginSession } from './accountLogin';
import { importChannelExport, readChannelExport } from '@runge-bot/db/channelArchive';
import { createOverlayAssetLibrary } from '@runge-bot/db/overlayAssets';

const USAGE = "Usage: yarn import <twitch-username> <file.zip|file.json>, or yarn import:force <twitch-username> <file> to replace all of the user's data with the file.";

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
    const contents = readChannelExport(fs.readFileSync(filePath), channels);

    // A new user needs a Twitch login to resolve the account ID.
    const user = await channels.findAccount(username) ?? await loginBroadcaster(repos, username);

    const summary = await importChannelExport(
      { channels, overlay: repos.overlay, library: createOverlayAssetLibrary(repos.overlay) },
      user.id,
      contents,
      { force },
    );
    console.log(`${force ? 'Forced import' : 'Import'} for ${username} finished:`);
    for (const [section, counts] of Object.entries(summary)) {
      const { added, skipped } = counts;
      const replaced = 'replaced' in counts && counts.replaced ? `, ${counts.replaced} replaced` : '';
      console.log(`  ${section}: ${added} added${replaced}${skipped ? `, ${skipped} already existed` : ''}`);
    }
  } finally {
    await db.close();
  }
};

importData().catch((error: unknown) => {
  console.error('Import failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
