import { ChatPort, ChatUser } from '../../domain/chat';
import { ChannelContext } from '../../domain/channel';

import { ACTION_NOT_ALLOWED, userHasAccess } from '../../actions/userRoles';
import { executeCommand, getCommandRequiredRole } from '../../commandDispatcher';
import { getBuiltinCommands } from '../../configuration/builtinCommands';
import { getChatCommandAliases } from '../../db/chatCommands';
import logger from '../../utils/logger';
import { formatKnownCommandsForChat, splitChatMessage } from '../../utils/chatMessage';

import {
  AI_COMMAND_ERROR_MESSAGE,
  getAiAccessDeniedMessage,
  getAiCommandCompletedMessage,
} from './aiConfig';
import { AiResult } from './types';

/** Commands the AI may run in a channel: the built-in ones and the channel's stored commands. */
export const getAiExecutableCommands = (channel: ChannelContext): Set<string> => new Set([
  ...getBuiltinCommands(),
  ...getChatCommandAliases(channel.broadcaster.twitchId),
]);

export const formatAiResponseForChat = (message: string, channel: ChannelContext): string => (
  formatKnownCommandsForChat(message, getAiExecutableCommands(channel))
);

export const createMentionedChat = (chat: ChatPort, channel: ChannelContext, username: string): ChatPort => ({
  say: (target, message) => chat.say(target, `@${username}, ${formatAiResponseForChat(message, channel)}`),
});

export const sayAi = (chat: ChatPort, channel: ChannelContext, username: string, response: string): void => {
  const formattedResponse = formatAiResponseForChat(response, channel);
  chat.say(channel.name, `@${username}, ${formattedResponse}`);
};

export const sendAiAnswer = (chat: ChatPort, channel: ChannelContext, username: string, answer: string): void => {
  logger.info(`AI answer: ${answer}`);
  for (const message of splitChatMessage(answer)) sayAi(chat, channel, username, message);
};

export const executeAiCommand = async (
  chat: ChatPort,
  mentionedChat: ChatPort,
  channel: ChannelContext,
  user: ChatUser,
  username: string,
  result: AiResult,
): Promise<void> => {
  const command = result.command!.name;
  const value = result.command!.value;

  if (!getAiExecutableCommands(channel).has(command) || !command.startsWith('!')) {
    sayAi(chat, channel, username, AI_COMMAND_ERROR_MESSAGE);
    return;
  }

  const requiredRole = getCommandRequiredRole(command, channel);
  if (requiredRole && !userHasAccess(user, requiredRole, channel)) {
    sayAi(chat, channel, username, getAiAccessDeniedMessage(ACTION_NOT_ALLOWED, requiredRole, command));
    logger.info(`AI command rejected for permissions: ${command}`);
    return;
  }

  const responses = await executeCommand({
    chat: mentionedChat,
    channel,
    user,
    command,
    value,
  });

  logger.info(`AI command processed: ${command}`);
  if (result.answer) {
    sendAiAnswer(chat, channel, username, result.answer);
  } else if (!responses.length) {
    sayAi(chat, channel, username, getAiCommandCompletedMessage(command));
  }
};
