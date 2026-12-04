import dotenv from 'dotenv';
dotenv.config();

import tmi from 'tmi.js';
import db from '../db';
import { initializeDatabase } from '../db/schema';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

const sendChatText = async () => {
  try {
    const username = normalizeTwitchUsername(process.argv[2] || '');
    const message = process.argv.slice(3).join(' ').trim();
    if (!username) {
      throw new Error('Usage: yarn run chat-text <twitch-username> "message". Usernames may include an optional leading @.');
    }
    if (!message) {
      throw new Error('Provide the message to send, for example: yarn run chat-text rungekutta93 "hello".');
    }
    process.env.BROADCAST_USERNAME = username;
    await initializeDatabase();

    const { getBotTokens } = await import('../services/twitch/auth');
    const { getChannelBot } = await import('../db/channels');
    const tokens = await getBotTokens({ avoidLogin: true });
    const botUsername = (await getChannelBot(username))?.twitchUsername;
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
    await new Promise<void>((resolve, reject) => {
      db.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
};

sendChatText().catch((error: unknown) => {
  console.error('Failed to send Twitch chat message:', error);
  process.exitCode = 1;
});
