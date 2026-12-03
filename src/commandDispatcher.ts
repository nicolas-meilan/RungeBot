import tmi from 'tmi.js';

import logger from './utils/logger';

import { sanitizeChatMessageText, splitChatMessage } from './utils/chatMessage';

import {
  UserRole,
  getUserRole,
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
  getChatCommandTextResponse,
  parseChatCommandTextArguments,
  parseEndpointArguments,
  parseChatCommandEndpointValue,
  parseStoredChatCommandEndpoint,
  renderChatCommandEndpointTemplate,
  splitTopLevelCommandSections,
  TemplateCommandResolver,
} from './services/chatCommandExecutor';
import { sendEventCommandExecuted } from './services/botEvents';
import Stream from './Stream';
import {
  addUniqueChatListItem,
  cleanChatList,
  createChatList,
  getChatListTemplateData,
  removeChatList,
  removeChatListItem,
  setChatListAvailability,
  updateChatListItem,
} from './db/chatLists';
import {
  CHAT_COMMAND_DATA_KEY,
  CHAT_EVENT_DATA_ARGUMENT,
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
  if (!Object.prototype.hasOwnProperty.call(runtimeContext, 'TIMESTAMP')) {
    runtimeContext = { ...runtimeContext, TIMESTAMP: Date.now() };
  }
  if (!Object.prototype.hasOwnProperty.call(runtimeContext, 'LIST')) {
    runtimeContext = { ...runtimeContext, LIST: await getChatListTemplateData(ownerId) };
  }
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
        async (alias, argumentsByName, forwardAllArguments) => {
          const referencedCommand = getChatCommand(ownerId, alias);
          const referencedEndpoint = referencedCommand
            ? parseChatCommandEndpointValue(referencedCommand.value)
            : undefined;
          if (!referencedCommand) {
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
        createTemplateCommandResolver(
          chatCommand.requiredRole,
          nextPath,
          tags,
          ownerId,
          undefined,
          runtimeContext,
        ),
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

  const response = await resolveMessageResponse(getChatCommandTextResponse(chatCommand.value).trim(), ownerId);
  if (!response) return '';
  const inputValue = typeof argumentInput === 'string'
    ? sanitizeChatMessageText(argumentInput)
    : '';
  const argumentsByName = typeof argumentInput === 'string'
    ? parseChatCommandTextArguments(chatCommand.value, argumentInput)
    : argumentInput;
  const renderedResponse = await renderChatCommandEndpointTemplate(
    response,
    {
      ...runtimeContext,
      ...argumentsByName,
      ENDPOINT_ARGUMENT: argumentsByName,
      VALUE: inputValue,
    },
    createTemplateCommandResolver(
      chatCommand.requiredRole,
      nextPath,
      tags,
      ownerId,
      executionMetadata,
      runtimeContext,
    ),
  );
  return renderedResponse;
};

const createTemplateCommandResolver = (
  parentRole: UserRole,
  commandPath: number[],
  tags: tmi.ChatUserstate,
  ownerId: string,
  executionMetadata: CommandExecutionMetadata | undefined,
  runtimeContext: Record<string, unknown>,
): TemplateCommandResolver => async (alias, rawArguments, renderValue) => {
  const normalizedAlias = `!${alias.replace(/^!/, '').toLowerCase()}`;
  const argumentsText = rawArguments === CHAT_EVENT_DATA_ARGUMENT
    ? ''
    : rawArguments
      ? await renderValue(rawArguments)
      : '';
  const listConfigurationResult = await executeListConfigurationCommand(
    ownerId,
    normalizedAlias,
    argumentsText,
  );
  if (listConfigurationResult !== undefined) {
    await refreshListTemplateData(ownerId, runtimeContext);
    return listConfigurationResult;
  }

  const nestedCommand = getChatCommand(ownerId, normalizedAlias);
  if (!nestedCommand) throw new Error(`Unknown stored command reference "${normalizedAlias}".`);
  if (!areCommandRolesCompatible(parentRole, nestedCommand.requiredRole)) {
    throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
  }
  if (!userHasAccess(tags, nestedCommand.requiredRole)) {
    throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
  }
  const nestedEndpoint = parseChatCommandEndpointValue(nestedCommand.value);
  return executeStoredChatCommand(
    nestedCommand,
    nestedEndpoint && !argumentsText ? {} : argumentsText,
    tags,
    ownerId,
    commandPath,
    executionMetadata,
    runtimeContext,
  );
};

const LIST_CONFIGURATION_COMMANDS = ['!addlist', '!removelist', '!addlistitem', '!removelistitem', '!updatelistitem', '!cleanlist', '!liston', '!listoff'];

/**
 * Keeps {LIST...} in sync after a list primitive runs inside a template. The LIST object is
 * mutated in place because rendering contexts are shallow copies that share this reference.
 */
const refreshListTemplateData = async (ownerId: string, runtimeContext: Record<string, unknown>): Promise<void> => {
  const current = runtimeContext.LIST;
  if (!current || typeof current !== 'object') return;
  const fresh = await getChatListTemplateData(ownerId);
  const target = current as Record<string, unknown>;
  for (const name of Object.keys(target)) delete target[name];
  Object.assign(target, fresh);
};

/**
 * List primitives called from a stored command template are authorized by that command: only the
 * broadcaster can create stored commands, and the viewer's access to the command itself was already
 * checked. This lets viewer commands such as !unirme write to a list.
 */
const executeListConfigurationCommand = async (
  ownerId: string,
  alias: string,
  rawArguments: string,
): Promise<boolean | undefined> => {
  if (!LIST_CONFIGURATION_COMMANDS.includes(alias)) return undefined;
  let sections: string[];
  try {
    sections = splitTopLevelCommandSections(rawArguments);
  } catch {
    return false;
  }
  try {
    if (alias === '!cleanlist' && sections.length === 1 && sections[0]) {
      await cleanChatList(ownerId, sections[0]);
      return true;
    }
    if ((alias === '!liston' || alias === '!listoff') && sections.length === 1 && sections[0]) {
      return setChatListAvailability(ownerId, sections[0], alias === '!liston');
    }
    if (alias === '!addlist' && sections.length >= 1 && sections.length <= 2 && sections[0]) {
      let initialItem: unknown;
      if (sections[1]) initialItem = JSON.parse(sections[1]);
      await createChatList(ownerId, sections[0], initialItem);
      return true;
    }
    if (alias === '!removelist' && sections.length === 1 && sections[0]) {
      return removeChatList(ownerId, sections[0]);
    }
    if (alias === '!addlistitem' && sections.length === 2 && sections[0] && sections[1]) {
      return (await addUniqueChatListItem(ownerId, sections[0], JSON.parse(sections[1]))) !== false;
    }
    if (alias === '!removelistitem' && sections.length === 2 && sections[0] && sections[1]) {
      return removeChatListItem(ownerId, sections[0], sections[1]);
    }
    if (alias === '!updatelistitem' && sections.length === 3 && sections[0] && sections[1] && sections[2]) {
      return updateChatListItem(ownerId, sections[0], sections[1], JSON.parse(sections[2]));
    }
  } catch {
    return false;
  }
  return false;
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

    const action = MOD_ACTIONS[command as keyof typeof MOD_ACTIONS]
      || BROADCASTER_ACTIONS[command as keyof typeof BROADCASTER_ACTIONS];
    if (!action) return;
    await action({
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
        USER: {
          username: tags.username || '',
          displayName: tags['display-name'] || tags.username || '',
          id: tags['user-id'] || '',
          isMod: !!tags.mod,
          isVip: !!tags.badges?.vip,
          isSub: !!tags.subscriber || !!tags.badges?.subscriber,
          isBroadcaster: getUserRole(tags) === UserRole.BROADCASTER,
        },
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
          endpointResponse: await getChatCommandEndpointTelemetryData(
            endpoint.response,
            executionMetadata.endpointResponse,
          ),
        }
        : {}),
      ...(endpoint && executionMetadata.endpointError !== undefined
        ? {
          endpointError: await getChatCommandEndpointTelemetryData(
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

const getEventCommandTags = (runtimeContext: Record<string, unknown>): tmi.ChatUserstate => {
  const user = runtimeContext.USER && typeof runtimeContext.USER === 'object'
    ? runtimeContext.USER as Record<string, unknown>
    : {};
  return {
    username: typeof user.username === 'string' ? user.username : '',
    'display-name': typeof user.displayName === 'string' ? user.displayName : '',
    badges: { broadcaster: '1' },
  };
};

export const executeChatEventAction = async (params: {
  chat: tmi.Client;
  channel: string;
  action: string;
  runtimeContext: Record<string, unknown>;
}): Promise<ChatEventActionResult> => {
  const action = params.action.trim();
  if (!action) return {};

  const commandMatch = /^\{\s*command\s*=\s*\(\s*!([a-z0-9]+)(?:\s+([\s\S]*?))?\s*\)\s*\}$/i.exec(action);
  if (commandMatch) {
    const alias = `!${commandMatch[1].toLowerCase()}`;
    const rawArguments = commandMatch[2]?.trim() || '';
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    const executionMetadata: CommandExecutionMetadata = {};
    const tags = getEventCommandTags(params.runtimeContext);
    const eventValue = rawArguments === CHAT_EVENT_DATA_ARGUMENT
      ? (typeof params.runtimeContext.VALUE === 'string' ? sanitizeChatMessageText(params.runtimeContext.VALUE) : '')
      : rawArguments
        ? await renderChatCommandEndpointTemplate(
          rawArguments,
          params.runtimeContext,
          createTemplateCommandResolver(
            UserRole.BROADCASTER,
            [],
            tags,
            ownerId,
            undefined,
            params.runtimeContext,
          ),
        )
        : (typeof params.runtimeContext.VALUE === 'string' ? sanitizeChatMessageText(params.runtimeContext.VALUE) : '');
    const chatCommand = getChatCommand(ownerId, alias);

    if (chatCommand) {
      const endpoint = parseChatCommandEndpointValue(chatCommand.value);
      const value = rawArguments === CHAT_EVENT_DATA_ARGUMENT ? '' : eventValue;
      const response = await executeStoredChatCommand(
        chatCommand,
        endpoint && (!rawArguments || rawArguments === CHAT_EVENT_DATA_ARGUMENT) ? {} : value,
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
        value: eventValue,
        ttsUser: params.runtimeContext.USER && typeof params.runtimeContext.USER === 'object'
          && typeof (params.runtimeContext.USER as Record<string, unknown>).username === 'string'
          ? (params.runtimeContext.USER as Record<string, unknown>).username as string
          : undefined,
      }, executionMetadata);
    } else {
      throw new Error(`Event action references unknown command "${alias}".`);
    }

    const endpoint = executionMetadata.endpoint;
    return {
      ...(endpoint && executionMetadata.endpointResponse !== undefined
        ? {
          endpointResponse: await getChatCommandEndpointTelemetryData(
            endpoint.response,
            executionMetadata.endpointResponse,
          ),
        }
        : {}),
      ...(endpoint && executionMetadata.endpointError !== undefined
        ? {
          endpointError: await getChatCommandEndpointTelemetryData(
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
      async (alias, argumentsByName, forwardAllArguments) => {
        const referencedCommand = getChatCommand(ownerId, alias);
        const referencedEndpoint = referencedCommand
          ? parseChatCommandEndpointValue(referencedCommand.value)
          : undefined;
        if (
          !referencedCommand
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
      undefined,
      createTemplateCommandResolver(
        UserRole.BROADCASTER,
        [],
        tags,
        ownerId,
        undefined,
        params.runtimeContext,
      ),
    );
    sendEventActionResponse(params.chat, params.channel, response);
    return {
      ...(executionMetadata.endpointResponse === undefined
        ? {}
        : {
          endpointResponse: await getChatCommandEndpointTelemetryData(
            endpoint.response,
            executionMetadata.endpointResponse,
          ),
        }),
      ...(executionMetadata.endpointError === undefined
        ? {}
        : {
          endpointError: await getChatCommandEndpointTelemetryData(
            endpoint.error,
            executionMetadata.endpointError,
            'ENDPOINT_ERROR',
          ),
        }),
    };
  }

  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const tags = getEventCommandTags(params.runtimeContext);
  const executionMetadata: CommandExecutionMetadata = {};
  const response = await renderChatCommandEndpointTemplate(
    action,
    params.runtimeContext,
    createTemplateCommandResolver(
      UserRole.BROADCASTER,
      [],
      tags,
      ownerId,
      executionMetadata,
      params.runtimeContext,
    ),
  );
  sendEventActionResponse(params.chat, params.channel, response);
  const resolvedEndpoint = executionMetadata.endpoint;
  return {
    ...(resolvedEndpoint && executionMetadata.endpointResponse !== undefined
      ? {
        endpointResponse: await getChatCommandEndpointTelemetryData(
          resolvedEndpoint.response,
          executionMetadata.endpointResponse,
        ),
      }
      : {}),
    ...(resolvedEndpoint && executionMetadata.endpointError !== undefined
      ? {
        endpointError: await getChatCommandEndpointTelemetryData(
          resolvedEndpoint.error,
          executionMetadata.endpointError,
          'ENDPOINT_ERROR',
        ),
      }
      : {}),
  };
};
