import tmi from 'tmi.js';
import { openDatabase } from '../db';
import { initializeDatabase } from '../db/schema';
import { createRepositories } from '../db/repositories';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { setBroadcasterUsername } from '../config/activeChannel';
import { getBotTokens } from '../services/twitch/auth';

const sendChatText = async () => {
  const username = normalizeTwitchUsername(process.argv[2] || '');
  const message = process.argv.slice(3).join(' ').trim();
  if (!username) {
    throw new Error('Usage: yarn run chat-text <twitch-username> "message". Usernames may include an optional leading @.');
  }
  if (!message) {
    throw new Error('Provide the message to send, for example: yarn run chat-text rungekutta93 "hello".');
  }
  setBroadcasterUsername(username);

  const db = await openDatabase();
  try {
    await initializeDatabase(db);
    const repos = createRepositories(db);

    const tokens = await getBotTokens(repos, { avoidLogin: true });
    const botUsername = (await repos.channels.getChannelBot(username))?.twitchUsername;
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
  console.error('Failed to send Twitch chat message:', error);
  process.exitCode = 1;
});
