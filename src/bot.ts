import { ChatPort } from './domain/chat';
import { ChannelContext } from './domain/channel';
import TwitchChatService, { OnNewMessage } from './services/twitch/TwitchChatService';
import connectToEvents from './services/twitch/events';
import { startChatTimers } from './services/chatTimers';
import { startChatListExpiration } from './services/chatListExpiration';

import { executeCommand, parseCommandMessage } from './commandDispatcher';
import { isAiMention, handleAiMention } from './services/aiService/aiService';

// tmi joins only this channel, so every message belongs to it. A7 routes messages by channel name.
const messageHandler = (chat: ChatPort, channel: ChannelContext): OnNewMessage => async ({ text, user, self }) => {
  const formattedMessage = text.trim();
  const isBotMessage = self || user.username.toLowerCase() === channel.bot.twitchUsername;

  if (!isBotMessage && !formattedMessage.startsWith('!') && isAiMention(formattedMessage, channel)) {
    await handleAiMention(chat, channel, user, formattedMessage);
    return;
  }

  const { command, value } = parseCommandMessage(formattedMessage);

  await executeCommand({ chat, channel, user, command, value });
};

const startBot = async (channel: ChannelContext) => {
  await TwitchChatService.initialize(
    channel.bot.twitchUsername,
    channel.name,
    (params) => messageHandler(TwitchChatService.chat, channel)(params),
    channel.repos,
  );

  await startChatTimers(TwitchChatService.chat, channel);
  startChatListExpiration(TwitchChatService.chat, channel);

  await connectToEvents(channel);
};

export default startBot;
