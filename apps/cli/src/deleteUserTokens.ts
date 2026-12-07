import { openDatabase } from '@twitch-bot/db';
import { migrateDatabase } from '@twitch-bot/db/migrate';
import { createRepositories } from '@twitch-bot/db/repositories';
import { normalizeTwitchUsername } from '@twitch-bot/core/utils/twitchUsername';

/** Deletes the tokens of one Twitch account, so it logs in again with yarn channel:add. Other accounts keep theirs. */
const deleteUserTokens = async () => {
  const username = normalizeTwitchUsername(process.argv[2] || '');
  if (!username || process.argv.length > 3) {
    throw new Error('Usage: yarn deleteUserTokens <twitch-username>. Usernames may include an optional leading @.');
  }

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const { users, tokens } = createRepositories(db);
    const user = await users.getUserByTwitchUsername(username);
    if (!user) throw new Error(`User "${username}" is not in the database.`);
    const deleted = await tokens.deleteAccountTokens(user.twitchId);
    console.log(deleted ? `Tokens of ${username} deleted.` : `${username} had no tokens.`);
  } finally {
    await db.close();
  }
};

deleteUserTokens().catch((error: unknown) => {
  console.error('Failed to delete Twitch tokens:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
