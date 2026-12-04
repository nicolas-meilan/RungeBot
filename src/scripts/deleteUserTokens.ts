import dotenv from 'dotenv';
dotenv.config();

import db from '../db';
import { initializeDatabase } from '../db/schema';
import { deleteTokens } from '../db/tokensdb';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

const deleteUserTokens = async () => {
  try {
    const username = normalizeTwitchUsername(process.argv[2] || '');
    if (!username) {
      throw new Error('Usage: yarn deleteUserTokens <twitch-username>. Usernames may include an optional leading @.');
    }
    process.env.BROADCAST_USERNAME = username;

    await initializeDatabase();
    const { LoginType } = await import('../services/twitch/auth');
    await Promise.all([
      deleteTokens(LoginType.BotUser),
      deleteTokens(LoginType.BroadcastUser),
    ]);
  } finally {
    await new Promise<void>((resolve, reject) => {
      db.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
};

deleteUserTokens().catch((error: unknown) => {
  console.error('Failed to delete Twitch tokens:', error);
  process.exitCode = 1;
});
