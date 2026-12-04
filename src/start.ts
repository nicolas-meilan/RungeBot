import { normalizeTwitchUsername } from './utils/twitchUsername';
import { AppConfigError, getAppConfig } from './config/appConfig';
import { setBroadcasterUsername } from './config/activeChannel';
import { initializeDatabase } from './db/schema';
import { initializeChatCommandPermissions } from './db/chatCommands';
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

  await initializeDatabase();
  await initializeChatCommandPermissions();
  await initializeBroadcastSession();
  await initializeBotSession();
  await startApplication(await loadChannelContext(username));
};

start().catch((error: unknown) => {
  // A configuration error already lists what to fix; its stack trace adds nothing.
  console.error('Application startup failed:', error instanceof AppConfigError ? error.message : error);
  process.exitCode = 1;
});
