import fs from 'fs';
import path from 'path';
import { openDatabase } from '@runge-bot/db';
import { getBackupDir } from '@runge-bot/config/paths';
import { resolveUserPath } from './dataTransferScript';
import { normalizeTwitchUsername } from '@runge-bot/core/utils/twitchUsername';
import { writeChannelArchive } from '@runge-bot/db/channelArchive';
import { migrateDatabase } from '@runge-bot/db/migrate';
import { createOverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import { createRepositories } from '@runge-bot/db/repositories';
import { createServices } from '@runge-bot/core/useCases/index';

const USAGE = 'Usage: yarn export <twitch-username> [file.zip]. Without a file, backup/<twitch-username>.zip is written: the channel data and its overlay files.';

const exportData = async () => {
  const [usernameArgument, fileArgument, ...rest] = process.argv.slice(2);
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || rest.length > 0) throw new Error(USAGE);
  const filePath = fileArgument
    ? resolveUserPath(fileArgument)
    : path.join(getBackupDir(), `${username}.zip`);

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const repos = createRepositories(db);
    const { channels } = createServices(repos);
    await repos.chatCommands.initializeChatCommandPermissions();
    const user = await channels.findAccount(username);
    if (!user) throw new Error(`User "${username}" is not in the database.`);

    const { data, archive } = await writeChannelArchive(channels, repos.overlay, createOverlayAssetLibrary(repos.overlay), user.id);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, archive);
    const overlay = data.overlay
      ? `, and ${data.overlay.triggers.length} overlay triggers with ${data.overlay.assets.length} files`
      : '';
    console.log(`Exported ${data.commands.length} commands, ${data.reactions.length} reactions, ${data.events.length} events, ${data.timers.length} timers, ${data.lists.length} lists${overlay} to ${filePath}.`);
  } finally {
    await db.close();
  }
};

exportData().catch((error: unknown) => {
  console.error('Export failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
