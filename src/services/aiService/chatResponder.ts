import { ChatPort, ChatUser } from '../../domain/chat';

import { ACTION_NOT_ALLOWED, userHasAccess } from '../../actions/userRoles';
import { executeCommand, getCommandRequiredRole } from '../../commandDispatcher';
import { getBuiltinCommands } from '../../configuration/builtinCommands';
import {
  getChatCommandAliases,
  getConfiguredChatCommandOwnerTwitchId,
} from '../../db/chatCommands';
import logger from '../../utils/logger';
import { formatKnownCommandsForChat, splitChatMessage } from '../../utils/chatMessage';

import {
  AI_COMMAND_ERROR_MESSAGE,
  getAiAccessDeniedMessage,
  getAiCommandCompletedMessage,
} from './aiConfig';
import { AiResult } from './types';

export const AI_EXECUTABLE_COMMANDS = new Set<string>(getBuiltinCommands());

const getAiExecutableCommands = (): Set<string> => {
  AI_EXECUTABLE_COMMANDS.clear();
  getBuiltinCommands().forEach((command) => AI_EXECUTABLE_COMMANDS.add(command));
  getChatCommandAliases(getConfiguredChatCommandOwnerTwitchId())
    .forEach((alias) => AI_EXECUTABLE_COMMANDS.add(alias));
  return AI_EXECUTABLE_COMMANDS;
};

export const formatAiResponseForChat = (message: string): string => (
  formatKnownCommandsForChat(message, getAiExecutableCommands())
);

export const createMentionedChat = (chat: ChatPort, username: string): ChatPort => ({
  say: (channel, message) => chat.say(channel, `@${username}, ${formatAiResponseForChat(message)}`),
});

export const sayAi = (chat: ChatPort, channel: string, username: string, response: string): void => {
  const formattedResponse = formatAiResponseForChat(response);
  chat.say(channel, `@${username}, ${formattedResponse}`);
};

export const sendAiAnswer = (chat: ChatPort, channel: string, username: string, answer: string): void => {
  logger.info(`AI answer: ${answer}`);
  for (const message of splitChatMessage(answer)) sayAi(chat, channel, username, message);
};

export const executeAiCommand = async (
  chat: ChatPort,
  mentionedChat: ChatPort,
  channel: string,
  user: ChatUser,
  username: string,
  result: AiResult,
): Promise<void> => {
  const command = result.command!.name;
  const value = result.command!.value;

  if (!getAiExecutableCommands().has(command) || !command.startsWith('!')) {
    sayAi(chat, channel, username, AI_COMMAND_ERROR_MESSAGE);
    return;
  }

  const requiredRole = getCommandRequiredRole(command);
  if (requiredRole && !userHasAccess(user, requiredRole)) {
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
