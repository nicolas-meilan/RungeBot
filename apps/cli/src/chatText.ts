import tmi from 'tmi.js';
import { openDatabase } from '@runge-bot/db';
import { migrateDatabase } from '@runge-bot/db/migrate';
import { createRepositories } from '@runge-bot/db/repositories';
import { normalizeTwitchUsername } from '@runge-bot/core/utils/twitchUsername';
import { getAccountTokens } from '@runge-bot/twitch/auth';

const sendChatText = async () => {
  const username = normalizeTwitchUsername(process.argv[2] || '');
  const message = process.argv.slice(3).join(' ').trim();
  if (!username) {
    throw new Error('Usage: yarn run chat-text <twitch-username> "message". Usernames may include an optional leading @.');
  }
  if (!message) {
    throw new Error('Provide the message to send, for example: yarn run chat-text rungekutta93 "hello".');
  }

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const repos = createRepositories(db);

    const bot = await repos.channels.getChannelBot(username);
    const tokens = bot && await getAccountTokens(repos, bot);
    const botUsername = bot?.twitchUsername;
    if (!tokens || !botUsername) {
      throw new Error('Bot credentials are unavailable. Authorize the bot before using chat-text.');
    }

    const chat = new tmi.Client({
      identity: {
        username: botUsername,
        password: `oauth:${tokens.access_token}`,
      },
      channels: [username],
    });

    let connected = false;
    try {
      await chat.connect();
      connected = true;
      await chat.say(username, message);
      console.info(`Message sent to #${username}.`);
    } finally {
      if (connected) {
        await chat.disconnect();
      }
    }
  } finally {
    await db.close();
  }
};

sendChatText().catch((error: unknown) => {
  console.error('Failed to send Twitch chat message:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
