import { normalizeTwitchUsername } from './utils/twitchUsername';
import { AppConfigError, getAppConfig } from './config/appConfig';
import { setBroadcasterUsername } from './config/activeChannel';
import { openDatabase } from './db';
import { initializeDatabase } from './db/schema';
import { createRepositories } from './db/repositories';
import { initializeBroadcastSession, initializeBotSession } from './services/twitch/auth';
import { loadChannelContext } from './services/channelContext';
import { startApplication } from './index';

const start = async (): Promise<void> => {
  const username = normalizeTwitchUsername(process.argv[2] || '');
  if (!username) {
    throw new Error('Usage: yarn start <twitch-username>. Usernames may include an optional leading @.');
  }

  // Fails before anything starts when .env is missing a required value or has an invalid one.
  getAppConfig();
  setBroadcasterUsername(username);

  // The connection stays open while the bot runs; it is only closed when startup fails.
  const db = await openDatabase();
  try {
    await initializeDatabase(db);
    const repos = createRepositories(db);
    await repos.chatCommands.initializeChatCommandPermissions();
    await initializeBroadcastSession(repos);
    await initializeBotSession(repos);
    await startApplication(await loadChannelContext(repos, username));
  } catch (error) {
    await db.close();
    throw error;
  }
};

start().catch((error: unknown) => {
  // A configuration error already lists what to fix; its stack trace adds nothing.
  console.error('Application startup failed:', error instanceof AppConfigError ? error.message : error);
  process.exitCode = 1;
});
