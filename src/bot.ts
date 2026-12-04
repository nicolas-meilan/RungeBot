import tmi from 'tmi.js';

import TwitchChatService, { OnNewMessage } from './services/twitch/TwitchChatService';
import connectToEvents from './services/twitch/events';
import { startChatTimers } from './services/chatTimers';
import { startChatListExpiration } from './services/chatListExpiration';

import { executeCommand, parseCommandMessage } from './commandDispatcher';
import { isAiMention, handleAiMention } from './services/aiService/aiService';

const BOT_USERNAME = process.env.BOT_USERNAME || '';
const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

const messageHandler = (chat: tmi.Client): OnNewMessage => async ({ channel, message, tags, self }) => {
  const formattedMessage = message.trim();
  const isBotMessage = self || Boolean(
    BOT_USERNAME && (tags.username || '').toLowerCase() === BOT_USERNAME.toLowerCase(),
  );

  if (!isBotMessage && !formattedMessage.startsWith('!') && isAiMention(formattedMessage)) {
    await handleAiMention(chat, channel, tags, formattedMessage);
    return;
  }

  const { command, value } = parseCommandMessage(formattedMessage);

  await executeCommand({ chat, channel, tags, command, value });
};

const startBot = async () => {
  await TwitchChatService.initialize(
    BOT_USERNAME,
    BROADCAST_USERNAME,
    (params) => messageHandler(TwitchChatService.chat)(params),
  );

  await startChatTimers(TwitchChatService.chat);
  startChatListExpiration(TwitchChatService.chat);

  await connectToEvents();
};

export default startBot;
