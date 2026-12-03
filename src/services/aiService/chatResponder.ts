import tmi from 'tmi.js';

import { userHasAccess } from '../../actions/userRoles';
import { executeCommand, getCommandRequiredRole } from '../../commandDispatcher';
import {
  ACTION_NOT_ALLOWED,
  AI_COMMAND_ERROR_MESSAGE,
  BOT_MESSAGES_CONFIG,
  BROADCASTER_MESSAGES_CONFIG,
  MODS_ACTIONS_CONFIG,
  TTS_KEY,
  USERS_ACTIONS_CONFIG,
  VIP_ACTIONS_CONFIG,
} from '../../configuration/chat';
import {
  getChatCommandAliases,
  getConfiguredChatCommandOwnerTwitchId,
} from '../../db/chatCommands';
import logger from '../../utils/logger';
import { formatKnownCommandsForChat, splitChatMessage } from '../../utils/chatMessage';

import {
  BOT_USERNAME,
  getAiAccessDeniedMessage,
  getAiCommandCompletedMessage,
} from './aiConfig';
import { AiResult } from './types';

const BUILTIN_AI_EXECUTABLE_COMMANDS = [
  ...USERS_ACTIONS_CONFIG,
  ...VIP_ACTIONS_CONFIG,
  ...MODS_ACTIONS_CONFIG,
  ...BOT_MESSAGES_CONFIG,
  ...BROADCASTER_MESSAGES_CONFIG,
];
export const AI_EXECUTABLE_COMMANDS = new Set(BUILTIN_AI_EXECUTABLE_COMMANDS);

const getAiExecutableCommands = (): Set<string> => {
  AI_EXECUTABLE_COMMANDS.clear();
  BUILTIN_AI_EXECUTABLE_COMMANDS.forEach((command) => AI_EXECUTABLE_COMMANDS.add(command));
  getChatCommandAliases(getConfiguredChatCommandOwnerTwitchId())
    .forEach((alias) => AI_EXECUTABLE_COMMANDS.add(alias));
  return AI_EXECUTABLE_COMMANDS;
};

export const formatAiResponseForChat = (message: string): string => (
  formatKnownCommandsForChat(message, getAiExecutableCommands())
);

export const createMentionedChat = (chat: tmi.Client, username: string): tmi.Client => new Proxy(chat, {
  get: (target, property, receiver) => {
    if (property !== 'say') return Reflect.get(target, property, receiver);
    return (channel: string, message: string) => target.say(channel, `@${username}, ${formatAiResponseForChat(message)}`);
  },
});

export const sayAi = (chat: tmi.Client, channel: string, username: string, response: string): void => {
  const formattedResponse = formatAiResponseForChat(response);
  chat.say(channel, `@${username}, ${formattedResponse}`);
};

export const sendAiAnswer = (chat: tmi.Client, channel: string, username: string, answer: string): void => {
  logger.info(`AI answer: ${answer}`);
  for (const message of splitChatMessage(answer)) sayAi(chat, channel, username, message);
};

export const executeAiCommand = async (
  chat: tmi.Client,
  mentionedChat: tmi.Client,
  channel: string,
  tags: tmi.ChatUserstate,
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
  if (requiredRole && !userHasAccess(tags, requiredRole)) {
    sayAi(chat, channel, username, getAiAccessDeniedMessage(ACTION_NOT_ALLOWED, requiredRole, command));
    logger.info(`AI command rejected for permissions: ${command}`);
    return;
  }

  await executeCommand({
    chat: mentionedChat,
    channel,
    tags,
    command,
    value,
    ttsUser: command === TTS_KEY ? BOT_USERNAME : undefined,
  });

  logger.info(`AI command processed: ${command}`);
  if (result.answer) {
    sendAiAnswer(chat, channel, username, result.answer);
  } else if (command !== '!game' && command !== '!categoria') {
    sayAi(chat, channel, username, getAiCommandCompletedMessage(command));
  }
};
