import { openDatabase } from '@runge-bot/db';
import { migrateDatabase } from '@runge-bot/db/migrate';
import { createRepositories } from '@runge-bot/db/repositories';
import { createServices } from '@runge-bot/core/useCases/index';
import { normalizeTwitchUsername } from '@runge-bot/core/utils/twitchUsername';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { getOverlayPageUrl } from '@runge-bot/config/overlayUrls';

const REGENERATE_FLAG = '--regenerate';
const USAGE = `Usage: yarn overlay:url <broadcaster> [${REGENERATE_FLAG}]. Usernames may include an optional leading @.`;

/**
 * Prints the overlay URL of a channel. With --regenerate, replaces its token first: the old URL
 * stops working, and the running bot closes the overlays that use it when it sends their next event.
 */
const overlayUrl = async () => {
  const args = process.argv.slice(2);
  const regenerate = args.includes(REGENERATE_FLAG);
  const [usernameArgument, ...rest] = args.filter((arg) => arg !== REGENERATE_FLAG);
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || rest.length > 0 || args.filter((arg) => arg === REGENERATE_FLAG).length > 1) throw new Error(USAGE);
  getAppConfig();

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const { channels } = createServices(createRepositories(db));
    const user = await channels.findAccount(username);
    const currentToken = user && await channels.getOverlayToken(user.id);
    if (!user || !currentToken) throw new Error(`${username} has no channel: add it with yarn channel:add.`);
    const token = regenerate ? await channels.regenerateOverlayToken(user.id) : currentToken;
    if (regenerate) console.log('Overlay token regenerated. Update the browser source in OBS.');
    console.log(`Overlay of ${username} (OBS browser source, keep it secret): ${getOverlayPageUrl(token)}`);
  } finally {
    await db.close();
  }
};

overlayUrl().catch((error: unknown) => {
  console.error('Getting the overlay URL failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
