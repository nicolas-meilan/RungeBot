import tmi from 'tmi.js';

import logger from './utils/logger';

import { sanitizeChatMessageText, splitChatMessage } from './utils/chatMessage';

import {
  UserRole,
  userHasAccess,
} from './actions/userRoles';
import {
  areCommandRolesCompatible,
  getBuiltinCommandRole,
} from './db/commandPermissions';

import MOD_ACTIONS from './actions/modActions';

import USER_ACTIONS from './actions/userActions';

import VIP_ACTIONS from './actions/vipActions';

import BROADCASTER_ACTIONS from './actions/broadcasterActions';

import CHAT_KEY_ACTIONS from './actions/chatKeyActions';
import {
  ChatCommand,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
  getChatCommand,
  getChatCommandDefaultValues,
  getConfiguredChatCommandOwnerTwitchId,
} from './db/chatCommands';
import {
  ChatCommandEndpointArguments,
  executeChatCommandEndpoint,
  getChatCommandEndpointTelemetryData,
  getChatCommandEndpointArgumentNames,
  getChatCommandEndpointPositionalArgumentNames,
  parseEndpointArguments,
  parseChatCommandEndpointValue,
  parseStoredChatCommandEndpoint,
  renderChatCommandEndpointTemplate,
} from './services/chatCommandExecutor';
import { sendEventCommandExecuted } from './services/botEvents';
import Stream from './Stream';
import {
  CHAT_COMMAND_DATA_KEY,
  CHAT_EVENT_DATA_ARGUMENT_PATTERN,
} from './configuration/chatCommandContext';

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

type CommandExecutionMetadata = {
  parameters?: ChatCommandEndpointArguments;
  endpoint?: ReturnType<typeof parseStoredChatCommandEndpoint>;
  endpointResponse?: unknown;
  endpointError?: unknown;
};

export const getCommandRequiredRole = (command: string): UserRole | undefined => {
  const builtinRole = getBuiltinCommandRole(command);
  if (builtinRole) return builtinRole;
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const chatCommand = getChatCommand(ownerId, command);
  if (chatCommand) return chatCommand.requiredRole;
  return undefined;
};

const getRequiredBuiltinRole = (command: string): UserRole => {
  const requiredRole = getBuiltinCommandRole(command);
  if (!requiredRole) throw new Error(`Built-in command "${command}" has no configured permission role.`);
  return requiredRole;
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

const parseCommandData = (value: string): Record<string, unknown> | undefined => {
  const input = value.trim();
  if (!input.startsWith('{')) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error('El argumento JSON no es válido. Usá un objeto, por ejemplo {"user_name":"Runge"}.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('El argumento JSON debe ser un objeto, por ejemplo {"user_name":"Runge"}.');
  }
  return parsed as Record<string, unknown>;
};

const executeStoredChatCommand = async (
  chatCommand: ChatCommand,
  argumentInput: string | ChatCommandEndpointArguments,
  tags: tmi.ChatUserstate,
  ownerId: string,
  commandPath: number[] = [],
  executionMetadata?: CommandExecutionMetadata,
  runtimeContext: Record<string, unknown> = {},
): Promise<string> => {
  if (commandPath.includes(chatCommand.id)) {
    throw new Error('Stored chat command contains a subcommand cycle.');
  }
  if (commandPath.length >= 5) {
    throw new Error('Stored chat command exceeded the subcommand depth limit.');
  }

  const nextPath = [...commandPath, chatCommand.id];
  const endpoint = parseChatCommandEndpointValue(chatCommand.value);
  if (endpoint) {
    const positionalArgumentNames = getChatCommandEndpointPositionalArgumentNames(endpoint);
    const positionalArgumentName = positionalArgumentNames[0];
    const argumentsByName = typeof argumentInput === 'string'
      ? parseEndpointArguments(
        argumentInput,
        positionalArgumentName,
        positionalArgumentNames,
        endpoint.argumentSeparator,
      )
      : argumentInput;
    const lookupValue = positionalArgumentName
      ? argumentsByName[positionalArgumentName]
      : undefined;
    const voidDefaults = Object.keys(argumentsByName).length === 0
      ? await getChatCommandDefaultValues(chatCommand.id, CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP)
      : undefined;
    const lookupDefaults = typeof lookupValue === 'string'
      && lookupValue.trim().toLowerCase() !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP
      ? await getChatCommandDefaultValues(chatCommand.id, lookupValue)
      : undefined;
    if (
      lookupDefaults?.result !== undefined
      && positionalArgumentName
      && Object.keys(argumentsByName).length === 1
      && typeof argumentsByName[positionalArgumentName] === 'string'
    ) {
      return lookupDefaults.result;
    }
    const defaultBodyValues = {
      ...voidDefaults?.body,
      ...lookupDefaults?.body,
    };
    const defaultArgumentValues = {
      ...voidDefaults?.arguments,
      ...lookupDefaults?.arguments,
    };
    const resolvedArguments = {
      ...defaultArgumentValues,
      ...argumentsByName,
    };
    if (executionMetadata) {
      executionMetadata.endpoint = endpoint;
      executionMetadata.parameters = resolvedArguments;
    }

    try {
      return await executeChatCommandEndpoint(
        endpoint,
        argumentsByName,
        async (alias, argumentsByName, referenceKind, forwardAllArguments) => {
          const referencedCommand = getChatCommand(ownerId, alias);
          const referencedEndpoint = referencedCommand
            ? parseChatCommandEndpointValue(referencedCommand.value)
            : undefined;
          if (!referencedCommand || (referenceKind === 'subcommand' && !referencedCommand.isSubcommand)) {
            throw new Error(`Endpoint references an unknown command "${alias}".`);
          }
          if (!areCommandRolesCompatible(chatCommand.requiredRole, referencedCommand.requiredRole)) {
            throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
          }
          if (!userHasAccess(tags, referencedCommand.requiredRole)) {
            throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
          }
          let childArguments = argumentsByName;
          if (forwardAllArguments && referencedEndpoint) {
            const childEndpoint = referencedEndpoint;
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
            undefined,
            runtimeContext,
          );
        },
        Object.keys(defaultBodyValues).length > 0 ? defaultBodyValues : undefined,
        Object.keys(defaultArgumentValues).length > 0 ? defaultArgumentValues : undefined,
        (result) => {
          if (!executionMetadata) return;
          if (result.response !== undefined) executionMetadata.endpointResponse = result.response;
          if (result.error !== undefined) executionMetadata.endpointError = result.error;
        },
        runtimeContext,
        async (resolvedValue) => (
          await getChatCommandDefaultValues(chatCommand.id, resolvedValue)
        )?.body,
      );
    } catch (error) {
      if (executionMetadata && executionMetadata.endpointError === undefined) {
        executionMetadata.endpointError = {
          message: error instanceof Error ? error.message : 'Endpoint execution failed.',
        };
      }
      throw error;
    }
  }

  const response = await resolveMessageResponse(chatCommand.value.trim(), ownerId);
  if (!response) return '';
  const inputValue = typeof argumentInput === 'string'
    ? sanitizeChatMessageText(argumentInput)
    : '';
  const argumentsByName = typeof argumentInput === 'string' ? {} : argumentInput;
  const renderedResponse = renderChatCommandEndpointTemplate(response, {
    ...runtimeContext,
    ...argumentsByName,
    ENDPOINT_ARGUMENT: argumentsByName,
    VALUE: inputValue,
  });
  if (/^\{if\s*=/.test(response.trim())) {
    const commandMatch = renderedResponse.trim().match(/^!?([a-z0-9]+)$/i);
    if (commandMatch) {
      const nestedCommand = getChatCommand(ownerId, `!${commandMatch[1].toLowerCase()}`);
      if (nestedCommand?.isSubcommand) {
        if (!areCommandRolesCompatible(chatCommand.requiredRole, nestedCommand.requiredRole)) {
          throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
        }
        if (!userHasAccess(tags, nestedCommand.requiredRole)) {
          throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
        }
        const nestedEndpoint = parseChatCommandEndpointValue(nestedCommand.value);
        return executeStoredChatCommand(
          nestedCommand,
          nestedEndpoint ? {} : '',
          tags,
          ownerId,
          nextPath,
          executionMetadata,
          runtimeContext,
        );
      }
    }
  }
  return renderedResponse;
};

const executeCommandInternal = async (
  { chat, channel, tags, command, value, ttsUser }: ExecuteCommandParams,
  executionMetadata: CommandExecutionMetadata,
): Promise<void> => {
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
    if (!userHasAccess(tags, getRequiredBuiltinRole(command))) {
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
    if (!userHasAccess(tags, getRequiredBuiltinRole(command))) {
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
    if (!userHasAccess(tags, getRequiredBuiltinRole(command))) {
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
    if (!userHasAccess(tags, getRequiredBuiltinRole(command))) {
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
    const data = parseCommandData(value);
    const endpoint = parseChatCommandEndpointValue(chatCommand.value);
    formattedResponse = await executeStoredChatCommand(
      chatCommand,
      data && endpoint ? {} : value,
      tags,
      ownerId,
      [],
      executionMetadata,
      {
        USERNAME: tags.username || '',
        DISPLAY_NAME: tags['display-name'] || tags.username || '',
        VALUE: sanitizeChatMessageText(value),
        STREAM_IS_ONLINE: Stream.shared.isOnline,
        ...(data ? { [CHAT_COMMAND_DATA_KEY]: data } : {}),
      },
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown endpoint error.';
    logger.error(`Failed to execute chat command "${command}": ${errorMessage}`);
    chat.say(
      channel,
      error instanceof ChatCommandPermissionError
        ? error.message
        : error instanceof Error && error.message.startsWith('El argumento JSON')
          ? error.message
          : 'No pude ejecutar el comando.',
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

export const executeCommand = async (params: ExecuteCommandParams): Promise<void> => {
  const { chat, command } = params;
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const storedCommand = getChatCommand(ownerId, command);
  const isBuiltinCommand = [
    USERS_ACTIONS_CONFIG,
    VIP_ACTIONS_CONFIG,
    MODS_ACTIONS_CONFIG,
    BOT_MESSAGES_CONFIG,
    BROADCASTER_MESSAGES_CONFIG,
  ].some((commands) => commands.includes(command));
  if (!isBuiltinCommand && !storedCommand) return;

  const responses: string[] = [];
  const observedChat = new Proxy(chat, {
    get(target, property) {
      if (property === 'say') {
        return (...args: Parameters<tmi.Client['say']>) => {
          if (typeof args[1] === 'string') responses.push(args[1]);
          return target.say(...args);
        };
      }
      const propertyValue = Reflect.get(target, property, target);
      return typeof propertyValue === 'function' ? propertyValue.bind(target) : propertyValue;
    },
  });
  const executionMetadata: CommandExecutionMetadata = {};

  try {
    await executeCommandInternal({
      ...params,
      chat: observedChat,
    }, executionMetadata);
  } finally {
    const endpoint = executionMetadata.endpoint;
    let inputData: unknown;
    try {
      const parsed: unknown = JSON.parse(params.value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) inputData = parsed;
    } catch {
      // Non-JSON command input is represented as endpoint parameters or raw input below.
    }
    await sendEventCommandExecuted({
      command: `!${command.replace(/^!/, '').toLowerCase()}`,
      source: 'chat',
      data: inputData ?? executionMetadata.parameters ?? {
        input: params.value,
        ...(command.toLowerCase() === '!tts'
          ? { username: params.tags.username || '' }
          : {}),
      },
      response: responses.join(' | '),
      ...(endpoint && executionMetadata.endpointResponse !== undefined
        ? {
          endpointResponse: getChatCommandEndpointTelemetryData(
            endpoint.response,
            executionMetadata.endpointResponse,
          ),
        }
        : {}),
      ...(endpoint && executionMetadata.endpointError !== undefined
        ? {
          endpointError: getChatCommandEndpointTelemetryData(
            endpoint.error,
            executionMetadata.endpointError,
            'ENDPOINT_ERROR',
          ),
        }
        : {}),
    });
  }
};

export type ChatEventActionResult = {
  endpointResponse?: unknown;
  endpointError?: unknown;
};

const sendEventActionResponse = (
  chat: tmi.Client,
  channel: string,
  response: string,
): void => {
  const sanitizedResponse = sanitizeChatMessageText(response).replace(/@{2,}/g, '@');
  if (!sanitizedResponse.trim()) return;
  for (const message of splitChatMessage(sanitizedResponse)) {
    chat.say(channel, message);
  }
};

const getEventCommandTags = (runtimeContext: Record<string, unknown>): tmi.ChatUserstate => ({
  username: typeof runtimeContext.USERNAME === 'string' ? runtimeContext.USERNAME : '',
  'display-name': typeof runtimeContext.DISPLAY_NAME === 'string'
    ? runtimeContext.DISPLAY_NAME
    : '',
  badges: { broadcaster: '1' },
});

export const executeChatEventAction = async (params: {
  chat: tmi.Client;
  channel: string;
  action: string;
  runtimeContext: Record<string, unknown>;
}): Promise<ChatEventActionResult> => {
  const action = params.action.trim();
  if (!action) return {};

  const commandMatch = new RegExp(
    `^!?([a-z0-9]+)(?:\\s+${CHAT_EVENT_DATA_ARGUMENT_PATTERN})?$`,
    'i',
  ).exec(action);
  if (commandMatch) {
    const alias = `!${commandMatch[1].toLowerCase()}`;
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    const chatCommand = getChatCommand(ownerId, alias);
    const executionMetadata: CommandExecutionMetadata = {};
    const tags = getEventCommandTags(params.runtimeContext);

    if (chatCommand) {
      const endpoint = parseChatCommandEndpointValue(chatCommand.value);
      const value = typeof params.runtimeContext.VALUE === 'string'
        ? sanitizeChatMessageText(params.runtimeContext.VALUE)
        : '';
      const response = await executeStoredChatCommand(
        chatCommand,
        endpoint ? {} : value,
        tags,
        ownerId,
        [],
        executionMetadata,
        params.runtimeContext,
      );
      sendEventActionResponse(params.chat, params.channel, response);
    } else if (
      USERS_ACTIONS_CONFIG.includes(alias)
      || VIP_ACTIONS_CONFIG.includes(alias)
      || MODS_ACTIONS_CONFIG.includes(alias)
    ) {
      await executeCommandInternal({
        chat: params.chat,
        channel: params.channel,
        tags,
        command: alias,
        value: typeof params.runtimeContext.VALUE === 'string'
          ? sanitizeChatMessageText(params.runtimeContext.VALUE)
          : '',
        ttsUser: typeof params.runtimeContext.USERNAME === 'string'
          ? params.runtimeContext.USERNAME
          : undefined,
      }, executionMetadata);
    } else {
      throw new Error(`Event action references unknown command "${alias}".`);
    }

    const endpoint = executionMetadata.endpoint;
    return {
      ...(endpoint && executionMetadata.endpointResponse !== undefined
        ? {
          endpointResponse: getChatCommandEndpointTelemetryData(
            endpoint.response,
            executionMetadata.endpointResponse,
          ),
        }
        : {}),
      ...(endpoint && executionMetadata.endpointError !== undefined
        ? {
          endpointError: getChatCommandEndpointTelemetryData(
            endpoint.error,
            executionMetadata.endpointError,
            'ENDPOINT_ERROR',
          ),
        }
        : {}),
    };
  }

  const endpoint = parseChatCommandEndpointValue(action);
  if (endpoint) {
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    const tags = getEventCommandTags(params.runtimeContext);
    const executionMetadata: CommandExecutionMetadata = { endpoint, parameters: {} };
    const response = await executeChatCommandEndpoint(
      endpoint,
      {},
      async (alias, argumentsByName, referenceKind, forwardAllArguments) => {
        const referencedCommand = getChatCommand(ownerId, alias);
        const referencedEndpoint = referencedCommand
          ? parseChatCommandEndpointValue(referencedCommand.value)
          : undefined;
        if (
          !referencedCommand
          || (referenceKind === 'subcommand' && !referencedCommand.isSubcommand)
        ) {
          throw new Error(`Endpoint references an unknown command "${alias}".`);
        }
        let childArguments = argumentsByName;
        if (forwardAllArguments && referencedEndpoint) {
          const childArgumentNames = getChatCommandEndpointArgumentNames(referencedEndpoint);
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
          [],
          undefined,
          params.runtimeContext,
        );
      },
      undefined,
      undefined,
      (result) => {
        if (result.response !== undefined) executionMetadata.endpointResponse = result.response;
        if (result.error !== undefined) executionMetadata.endpointError = result.error;
      },
      params.runtimeContext,
    );
    sendEventActionResponse(params.chat, params.channel, response);
    return {
      ...(executionMetadata.endpointResponse === undefined
        ? {}
        : {
          endpointResponse: getChatCommandEndpointTelemetryData(
            endpoint.response,
            executionMetadata.endpointResponse,
          ),
        }),
      ...(executionMetadata.endpointError === undefined
        ? {}
        : {
          endpointError: getChatCommandEndpointTelemetryData(
            endpoint.error,
            executionMetadata.endpointError,
            'ENDPOINT_ERROR',
          ),
        }),
    };
  }

  const response = renderChatCommandEndpointTemplate(action, params.runtimeContext);
  sendEventActionResponse(params.chat, params.channel, response);
  return {};
};
