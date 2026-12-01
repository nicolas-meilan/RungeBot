import tmi from 'tmi.js';

import logger from './utils/logger';

import { sanitizeChatMessageText, splitChatMessage } from './utils/chatMessage';

import {
  isCommandRoleCompatible,
  UserRole,
  userHasAccess,
} from './actions/userRoles';

import MOD_ACTIONS from './actions/modActions';

import USER_ACTIONS from './actions/userActions';

import VIP_ACTIONS from './actions/vipActions';

import BROADCASTER_ACTIONS from './actions/broadcasterActions';

import CHAT_KEY_ACTIONS from './actions/chatKeyActions';
import {
  ChatCommand,
  getChatCommand,
  getChatCommandDefaultValues,
  getConfiguredChatCommandOwnerTwitchId,
} from './db/chatCommands';
import {
  ChatCommandEndpointArguments,
  executeChatCommandEndpoint,
  getChatCommandEndpointArgumentNames,
  parseEndpointArguments,
  parseStoredChatCommandEndpoint,
} from './services/chatCommandEndpoints';

import {
  ACTION_NOT_ALLOWED,
  BOT_MESSAGES_CONFIG,
  BROADCASTER_MESSAGES_CONFIG,
  KEY_DELIMITER,
  MODS_ACTIONS_CONFIG,
  RESPONSES_KEYS,
  USERS_ACTIONS_CONFIG,
  VIP_ACTIONS_CONFIG,
} from './configuration/chat';

export type ExecuteCommandParams = {
  chat: tmi.Client;
  channel: string;
  tags: tmi.ChatUserstate;
  command: string;
  value: string;
  ttsUser?: string;
};

class ChatCommandPermissionError extends Error {}

export const getCommandRequiredRole = (command: string): UserRole | undefined => {
  if (VIP_ACTIONS_CONFIG.includes(command)) return UserRole.VIP;
  if (MODS_ACTIONS_CONFIG.includes(command)) return UserRole.MOD;
  if (BOT_MESSAGES_CONFIG.includes(command)) return UserRole.BOT;
  if (BROADCASTER_MESSAGES_CONFIG.includes(command)) return UserRole.BROADCASTER;
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const chatCommand = getChatCommand(ownerId, command);
  if (chatCommand && !chatCommand.isSubcommand) return chatCommand.requiredRole;
  return undefined;
};

export const parseCommandMessage = (message: string): { command: string; value: string } => {
  const originalCommand = message.split(' ')[0]?.trim() || '';
  const command = originalCommand.toLowerCase();
  const value = message.replace(originalCommand, '').trim();

  return { command, value };
};

const resolveMessageResponse = async (message: string, userId: string): Promise<string | undefined> => {
  try {
    if (!message) return;

    const key = message.split(KEY_DELIMITER)?.[1];
    const formattedKey = `${KEY_DELIMITER}${key}${KEY_DELIMITER}`;

    if (!RESPONSES_KEYS.includes(formattedKey)) return message;

    const keyValue = await (CHAT_KEY_ACTIONS[formattedKey]!)(undefined, userId);

    return message.replace(formattedKey, keyValue);
  } catch {
    logger.error(`Error processing the message: ${message}`);
  }
};

const executeStoredChatCommand = async (
  chatCommand: ChatCommand,
  argumentInput: string | ChatCommandEndpointArguments,
  tags: tmi.ChatUserstate,
  ownerId: string,
  commandPath: number[] = [],
): Promise<string> => {
  if (commandPath.includes(chatCommand.id)) {
    throw new Error('Stored chat command contains a subcommand cycle.');
  }
  if (commandPath.length >= 5) {
    throw new Error('Stored chat command exceeded the subcommand depth limit.');
  }

  const nextPath = [...commandPath, chatCommand.id];
  if (chatCommand.kind === 'endpoint') {
    const endpoint = parseStoredChatCommandEndpoint(chatCommand.value);
    const optionalArguments = new Set((endpoint.optionalArguments || []).map((name) => name.toLowerCase()));
    const positionalArgumentName = [...getChatCommandEndpointArgumentNames(endpoint)]
      .find((name) => !optionalArguments.has(name));
    const argumentsByName = typeof argumentInput === 'string'
      ? parseEndpointArguments(argumentInput, positionalArgumentName)
      : argumentInput;
    const lookupValue = positionalArgumentName
      ? argumentsByName[positionalArgumentName]
      : undefined;
    const defaults = typeof lookupValue === 'string'
      ? await getChatCommandDefaultValues(chatCommand.id, lookupValue)
      : undefined;
    if (
      defaults?.result !== undefined
      && positionalArgumentName
      && Object.keys(argumentsByName).length === 1
      && typeof argumentsByName[positionalArgumentName] === 'string'
    ) {
      return defaults.result;
    }

    return executeChatCommandEndpoint(
      endpoint,
      argumentsByName,
      async (alias, argumentsByName, referenceKind, forwardAllArguments) => {
        const referencedCommand = getChatCommand(ownerId, alias);
        if (!referencedCommand || (referenceKind === 'subcommand' && !referencedCommand.isSubcommand)) {
          throw new Error(`Endpoint references an unknown command "${alias}".`);
        }
        if (!isCommandRoleCompatible(chatCommand.requiredRole, referencedCommand.requiredRole)) {
          throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
        }
        if (!userHasAccess(tags, referencedCommand.requiredRole)) {
          throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
        }
        let childArguments = argumentsByName;
        if (forwardAllArguments && referencedCommand.kind === 'endpoint') {
          const childEndpoint = parseStoredChatCommandEndpoint(referencedCommand.value);
          const childArgumentNames = getChatCommandEndpointArgumentNames(childEndpoint);
          childArguments = Object.fromEntries(
            Object.entries(argumentsByName)
              .filter(([name]) => childArgumentNames.has(name)),
          );
        }
        return executeStoredChatCommand(
          referencedCommand,
          childArguments,
          tags,
          ownerId,
          nextPath,
        );
      },
      defaults && Object.keys(defaults.body).length > 0 ? defaults.body : undefined,
    );
  }

  const response = await resolveMessageResponse(chatCommand.value.trim(), ownerId);
  if (!response || typeof argumentInput === 'string') return response || '';
  return response.replace(/\{([a-z][a-z0-9_]*)\}/gi, (_match, name: string) => {
    const argument = argumentInput[name.toLowerCase()];
    if (argument === undefined) throw new Error(`Missing subcommand argument "${name.toLowerCase()}".`);
    return Array.isArray(argument) ? argument.join(', ') : argument;
  });
};

export const executeCommand = async ({ chat, channel, tags, command, value, ttsUser }: ExecuteCommandParams): Promise<void> => {
  if (USERS_ACTIONS_CONFIG.includes(command)) {
    await USER_ACTIONS[command as keyof typeof USER_ACTIONS]({
      chat,
      value,
      username: tags.username,
      ttsUser,
      tags,
    });

    return;
  }

  if (VIP_ACTIONS_CONFIG.includes(command)) {
    if (!userHasAccess(tags, UserRole.VIP)) {
      chat.say(channel, ACTION_NOT_ALLOWED);
      logger.info(`BOT: ${ACTION_NOT_ALLOWED}`);
      return;
    }

    await VIP_ACTIONS[command as keyof typeof VIP_ACTIONS]({
      chat,
      value,
      username: tags.username,
      ttsUser,
      tags,
    });

    return;
  }

  if (MODS_ACTIONS_CONFIG.includes(command)) {
    if (!userHasAccess(tags, UserRole.MOD)) {
      chat.say(channel, ACTION_NOT_ALLOWED);
      logger.info(`BOT: ${ACTION_NOT_ALLOWED}`);
      return;
    }

    await MOD_ACTIONS[command as keyof typeof MOD_ACTIONS]({
      chat,
      value,
      username: tags.username,
      ttsUser,
      tags,
    });

    return;
  }

  if (BOT_MESSAGES_CONFIG.includes(command)) {
    if (!userHasAccess(tags, UserRole.BOT)) {
      chat.say(channel, ACTION_NOT_ALLOWED);
      logger.info(`BOT: ${ACTION_NOT_ALLOWED}`);
      return;
    }

    await BROADCASTER_ACTIONS[command as keyof typeof BROADCASTER_ACTIONS]({
      chat,
      value,
    });

    return;
  }

  if (BROADCASTER_MESSAGES_CONFIG.includes(command)) {
    if (!userHasAccess(tags, UserRole.BROADCASTER)) {
      chat.say(channel, ACTION_NOT_ALLOWED);
      logger.info(`BOT: ${ACTION_NOT_ALLOWED}`);
      return;
    }

    await BROADCASTER_ACTIONS[command as keyof typeof BROADCASTER_ACTIONS]({
      chat,
      value,
    });

    return;
  }

  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const chatCommand = getChatCommand(ownerId, command);
  if (!chatCommand) return;
  if (chatCommand.isSubcommand) return;

  if (!userHasAccess(tags, chatCommand.requiredRole)) {
    chat.say(channel, ACTION_NOT_ALLOWED);
    return;
  }

  let formattedResponse: string | undefined;
  try {
    formattedResponse = await executeStoredChatCommand(chatCommand, value, tags, ownerId);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown endpoint error.';
    logger.error(`Failed to execute chat command "${command}": ${errorMessage}`);
    chat.say(
      channel,
      error instanceof ChatCommandPermissionError ? error.message : 'No pude ejecutar el comando.',
    );
    return;
  }

  if (!formattedResponse) return;
  const sanitizedResponse = sanitizeChatMessageText(formattedResponse);
  if (!sanitizedResponse) return;

  logger.info(`BOT: ${sanitizedResponse}`);

  for (const message of splitChatMessage(sanitizedResponse)) {
    chat.say(channel, message);
  }
};
