import { openDatabase } from '@twitch-bot/db';
import { migrateDatabase } from '@twitch-bot/db/migrate';
import { createRepositories } from '@twitch-bot/db/repositories';
import { normalizeTwitchUsername } from '@twitch-bot/core/utils/twitchUsername';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import { openLoginSession } from './accountLogin';
import type { TwitchUser } from '@twitch-bot/core/domain/accounts';
import { getOverlayPageUrl } from '@twitch-bot/config/overlayUrls';

const USAGE = 'Usage: yarn channel:add <broadcaster> <bot>. The bot may be the broadcaster\'s own account. Usernames may include an optional leading @.';

/**
 * Adds a channel: logs in its broadcaster and its bot when their tokens are missing, expired, or lack
 * a scope, and assigns the bot to the channel. With the server running, the logins go through it and
 * it starts the channel right away; otherwise the channel starts with the next yarn start.
 */
const addChannel = async () => {
  const [broadcasterArgument, botArgument, ...rest] = process.argv.slice(2);
  const broadcasterUsername = normalizeTwitchUsername(broadcasterArgument || '');
  const botUsername = normalizeTwitchUsername(botArgument || '');
  if (!broadcasterUsername || !botUsername || rest.length > 0) throw new Error(USAGE);
  getAppConfig();

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const repos = createRepositories(db);
    await repos.chatCommands.initializeChatCommandPermissions();
    const logins = await openLoginSession(repos);
    let broadcaster: TwitchUser;
    try {
      broadcaster = (await logins.ensureBroadcaster(broadcasterUsername)).account;
      const { account: bot, channelReady } = await logins.ensureBot(broadcaster, botUsername);
      const next = logins.throughServer && channelReady ? 'The running server started it.' : 'Start the bot with yarn start.';
      console.log(`Channel ${broadcaster.twitchUsername} is ready with the bot ${bot.twitchUsername}. ${next}`);
    } finally {
      await logins.close();
    }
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
