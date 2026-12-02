import dotenv from 'dotenv';
dotenv.config();

import logger from '../utils/logger';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

const initialize = async () => {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const usernameArg = args.find((argument) => argument !== '--force') || '';
  if (args.some((argument) => argument !== '--force' && argument !== usernameArg)) {
    throw new Error('Usage: yarn seedChatCommands <twitch-username> or yarn seedChatCommands:force <twitch-username>.');
  }
  const username = normalizeTwitchUsername(usernameArg);
  if (!username) {
    throw new Error('Usage: yarn seedChatCommands <twitch-username> or yarn seedChatCommands:force <twitch-username>. Usernames may include an optional leading @.');
  }
  process.env.BROADCAST_USERNAME = username;

  const { default: db } = await import('../db');

  try {
    const [
      { initializeDatabase },
      { initializeChatCommandPermissions },
      { seedChatCommandDefaults },
      { initializeBroadcastSession },
    ] = await Promise.all([
      import('../db/schema'),
      import('../db/chatCommands'),
      import('../db/seeds/chatCommands'),
      import('../services/twitch/auth'),
    ]);

    await initializeDatabase();
    await initializeChatCommandPermissions();
    await initializeBroadcastSession();
    await seedChatCommandDefaults(force);
    logger.info(force
      ? 'Default chat commands, events, and values forcibly seeded.'
      : 'Default chat commands, events, and values seeded.');
  } finally {
    await new Promise<void>((resolve, reject) => {
      db.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  }
};

initialize().catch((error: unknown) => {
  logger.error('Failed to seed default chat commands:', error);
  process.exitCode = 1;
});
