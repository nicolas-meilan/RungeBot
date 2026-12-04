import tmi from 'tmi.js';

import TwitchChatService, { OnNewMessage } from './services/twitch/TwitchChatService';
import connectToEvents from './services/twitch/events';
import { startChatTimers } from './services/chatTimers';
import { startChatListExpiration } from './services/chatListExpiration';

import { executeCommand, parseCommandMessage } from './commandDispatcher';
import { isAiMention, handleAiMention } from './services/aiService/aiService';
import { getBotUsername } from './services/twitch/accounts';
import { getBroadcasterUsername } from './config/activeChannel';

const messageHandler = (chat: tmi.Client): OnNewMessage => async ({ channel, message, tags, self }) => {
  const formattedMessage = message.trim();
  const botUsername = getBotUsername();
  const isBotMessage = self || Boolean(
    botUsername && (tags.username || '').toLowerCase() === botUsername,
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
    getBotUsername(),
    getBroadcasterUsername(),
    (params) => messageHandler(TwitchChatService.chat)(params),
  );

  await startChatTimers(TwitchChatService.chat);
  startChatListExpiration(TwitchChatService.chat);

  await connectToEvents();
};

export default startBot;
