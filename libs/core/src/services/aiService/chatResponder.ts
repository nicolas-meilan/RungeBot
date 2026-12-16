import { ChatPort, ChatUser } from '../../domain/chat';
import { ChannelContext } from '../../domain/channel';

import { describeAllowedRoles, isBroadcasterUser, userHasAccess } from '../../actions/userRoles';
import { executeCommand, getCommandAllowedRoles } from '../../commandDispatcher';
import { getBuiltinCommands } from '../../configuration/builtinCommands';
import { getCommandPrefix } from '../../configuration/commandPrefix';
import { isCommandCoolingDown } from '../commandCooldowns';
import logger from '../../utils/logger';
import { formatKnownCommandsForChat, sanitizeChatMessageText, truncateChatText } from '../../utils/chatMessage';

import { AI_MAX_ANSWER_LENGTH, getAiExecutableCommands, getAiMessages } from './aiConfig';
import { AiCommand } from './types';

export const formatAiResponseForChat = (message: string, channel: ChannelContext): string => (
  formatKnownCommandsForChat(message, [
    ...getBuiltinCommands(),
    ...channel.repos.chatCommands.getChatCommandAliases(channel.id),
  ])
);

export const createMentionedChat = (chat: ChatPort, channel: ChannelContext, username: string): ChatPort => ({
  say: (target, message) => chat.say(target, `@${username}, ${formatAiResponseForChat(message, channel)}`),
});

/** Says a text of the AI in one message of limited length, naming the commands with the channel's prefix. */
export const sayAi = (chat: ChatPort, channel: ChannelContext, username: string, response: string): void => {
  const singleLine = sanitizeChatMessageText(response.replace(/\s+/g, ' ')).trim();
  const formattedResponse = formatAiResponseForChat(singleLine, channel)
    .replace(/\(!(?=[\p{L}\p{N}_])/gu, () => `(${getCommandPrefix(channel)}`);
  chat.say(channel.name, `@${username}, ${truncateChatText(formattedResponse, AI_MAX_ANSWER_LENGTH)}`);
};

/** Runs the command the AI chose, as the user who asked, after saying in the chat which one it is. */
export const executeAiCommand = async (
  chat: ChatPort,
  mentionedChat: ChatPort,
  channel: ChannelContext,
  user: ChatUser,
  username: string,
  { name: command, value }: AiCommand,
): Promise<void> => {
  const messages = getAiMessages(channel);
  if (!getAiExecutableCommands(channel).has(command)) {
    sayAi(chat, channel, username, messages.commandError);
    return;
  }

  const allowedRoles = getCommandAllowedRoles(command, channel);
  if (allowedRoles && !userHasAccess(user, allowedRoles, channel)) {
    sayAi(chat, channel, username, messages.accessDenied(command, describeAllowedRoles(channel, allowedRoles)));
    logger.info(`AI command rejected for permissions: ${command}`);
    return;
  }

  // The dispatcher would silently skip it: say so instead of announcing a command that does not run.
  const storedCommand = channel.repos.chatCommands.getChatCommand(channel.id, command);
  const skipsCooldown = user.isMod || isBroadcasterUser(user, channel);
  if (storedCommand && !skipsCooldown && isCommandCoolingDown(channel, storedCommand)) {
    sayAi(chat, channel, username, messages.coolingDown(command));
    return;
  }

  sayAi(chat, channel, username, messages.running(`${command} ${value}`.trim()));
  await executeCommand({
    chat: mentionedChat,
    channel,
    user,
    command,
    value,
  });

  logger.info(`AI command processed: ${command}`);
};
