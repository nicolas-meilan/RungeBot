import { ChatPort, ChatUser } from '../../domain/chat';
import { ChannelContext } from '../../domain/channel';

import { describeAllowedRoles, isBroadcasterUser, userHasAccess } from '../../actions/userRoles';
import { executeCommand, getCommandAllowedRoles } from '../../commandDispatcher';
import { getBuiltinCommands } from '../../configuration/builtinCommands';
import { isMusicCommand, MUSIC_COMMAND, MUSIC_SHORTCUT_NAMES, parseMusicCommand } from '../../configuration/musicCommands';
import { describeMusicCommands, getActiveMusicCommands } from '../music/musicChat';
import { isCommandCoolingDown, isMusicCoolingDown } from '../commandCooldowns';
import logger from '../../utils/logger';
import { formatKnownCommandsForChat, sanitizeChatMessageText, truncateChatText } from '../../utils/chatMessage';

import { AI_MAX_ANSWER_LENGTH, getAiExecutableCommands, getAiMessages } from './aiConfig';
import { AiCommand } from './types';

export const formatAiResponseForChat = (message: string, channel: ChannelContext): string => (
  formatKnownCommandsForChat(message, [
    ...getBuiltinCommands(),
    MUSIC_COMMAND,
    ...MUSIC_SHORTCUT_NAMES.map((name) => `!${name}`),
    ...channel.repos.chatCommands.getChatCommandAliases(channel.id),
  ])
);

export const createMentionedChat = (chat: ChatPort, channel: ChannelContext, username: string): ChatPort => ({
  say: (target, message) => {
    // The answers of the music name who asked too: once is enough.
    const named = `@${username} `;
    const text = message.toLowerCase().startsWith(named.toLowerCase()) ? message.slice(named.length) : message;
    return chat.say(target, `@${username}, ${formatAiResponseForChat(text, channel)}`);
  },
});

/** Says a text of the AI in one message of limited length. */
export const sayAi = (chat: ChatPort, channel: ChannelContext, username: string, response: string): void => {
  const singleLine = sanitizeChatMessageText(response.replace(/\s+/g, ' ')).trim();
  const formattedResponse = formatAiResponseForChat(singleLine, channel);
  chat.say(channel.name, `@${username}, ${truncateChatText(formattedResponse, AI_MAX_ANSWER_LENGTH)}`);
};

/** Runs the command the AI chose, as the user who asked, after saying in the chat which one it is. */
export const executeAiCommand = async (
  chat: ChatPort,
  mentionedChat: ChatPort,
  channel: ChannelContext,
  user: ChatUser,
  username: string,
  asked: AiCommand,
): Promise<void> => {
  const messages = getAiMessages(channel);
  // The prompt names the commands of the music whole, so the model may write "!songs skip" as the name.
  const [command, ...rest] = asked.name.split(/\s+/);
  const value = [...rest, asked.value].join(' ').trim();
  const isMusic = isMusicCommand(command) && (await getActiveMusicCommands(channel)).includes(command);
  const name = isMusic ? parseMusicCommand(command, value)?.name : undefined;
  const music = name && (await describeMusicCommands(channel)).find((info) => info.name === name);
  if (isMusic ? !music : !getAiExecutableCommands(channel).has(command)) {
    sayAi(chat, channel, username, messages.commandError);
    return;
  }

  const allowedRoles = music ? music.allowedRoles : getCommandAllowedRoles(command, channel);
  if (allowedRoles && !userHasAccess(user, allowedRoles, channel)) {
    sayAi(chat, channel, username, messages.accessDenied(music?.command ?? command, describeAllowedRoles(channel, allowedRoles)));
    logger.info(`AI command rejected for permissions: ${command}`);
    return;
  }

  // The dispatcher would silently skip it: say so instead of announcing a command that does not run.
  const storedCommand = channel.repos.chatCommands.getChatCommand(channel.id, command);
  const skipsCooldown = user.isMod || isBroadcasterUser(user, channel);
  const isCoolingDown = !skipsCooldown && (music
    ? isMusicCoolingDown(channel, user.id, (await channel.services.music.getSettings(channel.id)).cooldownSeconds)
    : storedCommand !== undefined && isCommandCoolingDown(channel, storedCommand));
  if (isCoolingDown) {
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
