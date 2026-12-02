import dotenv from 'dotenv';
import { normalizeTwitchUsername } from './utils/twitchUsername';

dotenv.config();

const start = async (): Promise<void> => {
  const username = normalizeTwitchUsername(process.argv[2] || '');
  if (!username) {
    throw new Error('Usage: yarn start <twitch-username>. Usernames may include an optional leading @.');
  }

  process.env.BROADCAST_USERNAME = username;
  delete process.env.BROADCAST_ACCOUNT_ID;

  const { initializeDatabase } = await import('./db/schema');
  await initializeDatabase();

  const { initializeChatCommandPermissions } = await import('./db/chatCommands');
  await initializeChatCommandPermissions();

  const { initializeBroadcastSession } = await import('./services/twitch/auth');
  await initializeBroadcastSession();

  await import('./index');
};

start().catch((error: unknown) => {
  console.error('Application startup failed:', error);
  process.exitCode = 1;
});
