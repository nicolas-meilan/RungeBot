import { openDatabase } from '../db';
import { initializeDatabase } from '../db/schema';
import { createRepositories } from '../db/repositories';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { setBroadcasterUsername } from '../config/activeChannel';
import { LoginType } from '../services/twitch/auth';

const deleteUserTokens = async () => {
  const username = normalizeTwitchUsername(process.argv[2] || '');
  if (!username) {
    throw new Error('Usage: yarn deleteUserTokens <twitch-username>. Usernames may include an optional leading @.');
  }
  setBroadcasterUsername(username);

  const db = await openDatabase();
  try {
    await initializeDatabase(db);
    const { tokens } = createRepositories(db);
    await Promise.all([
      tokens.deleteTokens(LoginType.BotUser),
      tokens.deleteTokens(LoginType.BroadcastUser),
    ]);
  } finally {
    await db.close();
  }
};

deleteUserTokens().catch((error: unknown) => {
  console.error('Failed to delete Twitch tokens:', error);
  process.exitCode = 1;
});
