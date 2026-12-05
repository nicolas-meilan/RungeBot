import { openDatabase } from '../db';
import { initializeDatabase } from '../db/schema';
import { createRepositories } from '../db/repositories';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { getAppConfig } from '../config/appConfig';
import { ensureBotLogin, ensureBroadcasterLogin } from '../services/twitch/auth';
import { getOverlayPageUrl } from '../services/obsViewsServer';

const USAGE = 'Usage: yarn channel:add <broadcaster> <bot>. The bot may be the broadcaster\'s own account. Usernames may include an optional leading @.';

/**
 * Adds a channel: logs in its broadcaster and its bot when their tokens are missing, expired, or lack
 * a scope, and assigns the bot to the channel. The running bot picks the channel up on its next start.
 */
const addChannel = async () => {
  const [broadcasterArgument, botArgument, ...rest] = process.argv.slice(2);
  const broadcasterUsername = normalizeTwitchUsername(broadcasterArgument || '');
  const botUsername = normalizeTwitchUsername(botArgument || '');
  if (!broadcasterUsername || !botUsername || rest.length > 0) throw new Error(USAGE);
  getAppConfig();

  const db = await openDatabase();
  try {
    await initializeDatabase(db);
    const repos = createRepositories(db);
    await repos.chatCommands.initializeChatCommandPermissions();
    const broadcaster = await ensureBroadcasterLogin(repos, broadcasterUsername);
    const bot = await ensureBotLogin(repos, broadcaster, botUsername);
    console.log(`Channel ${broadcaster.twitchUsername} is ready with the bot ${bot.twitchUsername}. Start (or restart) the bot with yarn start.`);
    const overlayToken = await repos.channels.getOverlayToken(broadcaster.id);
    if (overlayToken) console.log(`Overlay (OBS browser source, keep it secret): ${getOverlayPageUrl(overlayToken)}`);
  } finally {
    await db.close();
  }
};

addChannel().catch((error: unknown) => {
  console.error('Adding the channel failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
