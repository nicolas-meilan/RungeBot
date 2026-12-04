import logger from './utils/logger';

import { sanitizeChatMessageText, splitChatMessage } from './utils/chatMessage';
import { getBroadcasterUsername } from './config/activeChannel';
import { ChatPort, ChatUser } from './domain/chat';

import {
  ACTION_NOT_ALLOWED,
  UserRole,
  getUserRole,
  userHasAccess,
} from './actions/userRoles';
import { areCommandRolesCompatible } from './db/commandPermissions';

import { runAdminCommand } from './actions/adminCommands';
import { runInfoCommand } from './actions/infoCommands';
import { BuiltinCommandHandler } from './actions/type';
import {
  ChatCommand,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
  getChatCommand,
  getChatCommandDefaultValues,
  getConfiguredChatCommandOwnerTwitchId,
} from './db/chatCommands';
import {
  ChatCommandArguments,
  ChatCommandDefinition,
  executeChatCommandDefinition,
  getChatCommandArgumentNames,
  getChatCommandEndpointTelemetryData,
  getChatCommandPositionalArgumentNames,
  parseChatCommandArguments,
  parseChatCommandDefinition,
  renderChatCommandTemplate,
  TemplateCommandResolver,
} from './services/chatCommandExecutor';
import { sendEventCommandExecuted } from './services/botEvents';
import Stream from './Stream';
import { getChatListTemplateData } from './db/chatLists';
import {
  CHAT_COMMAND_DATA_KEY,
  CHAT_EVENT_DATA_ARGUMENT,
  TemplateRuntimeContext,
} from './configuration/chatCommandVariables';

import { BuiltinCommand, isBuiltinCommand, isChannelSettingsCommand, isInfoCommand } from './configuration/builtinCommands';
import { getBuiltinCommandRequiredRole } from './db/channelSettings';

export type ExecuteCommandParams = {
  chat: ChatPort;
  channel: string;
  user: ChatUser;
  command: string;
  value: string;
};

class ChatCommandPermissionError extends Error {}
class InvalidCommandDataError extends Error {}

type CommandExecutionMetadata = {
  parameters?: ChatCommandArguments;
  /** Arguments of the command the user ran, with its default values applied. */
  commandArguments?: ChatCommandArguments;
  definition?: ChatCommandDefinition;
  endpointResponse?: unknown;
  endpointError?: unknown;
  argumentsDepth?: number;
};

export const getCommandRequiredRole = (command: string): UserRole | undefined => {
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const builtinRole = getBuiltinCommandRequiredRole(ownerId, command);
  if (builtinRole) return builtinRole;
  const chatCommand = getChatCommand(ownerId, command);
  if (chatCommand) return chatCommand.requiredRole;
  return undefined;
};

const getRequiredBuiltinRole = (command: string): UserRole => {
  const requiredRole = getBuiltinCommandRequiredRole(getConfiguredChatCommandOwnerTwitchId(), command);
  if (!requiredRole) throw new Error(`Built-in command "${command}" has no configured permission role.`);
  return requiredRole;
};

export const parseCommandMessage = (message: string): { command: string; value: string } => {
  const originalCommand = message.split(' ')[0]?.trim() || '';
  const command = originalCommand.toLowerCase();
  const value = message.replace(originalCommand, '').trim();

  return { command, value };
};

const parseCommandData = (value: string): Record<string, unknown> | undefined => {
  const input = value.trim();
  if (!input.startsWith('{')) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new InvalidCommandDataError('The JSON argument is not valid. Use an object, for example {"user_name":"Runge"}.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InvalidCommandDataError('The JSON argument must be an object, for example {"user_name":"Runge"}.');
  }
  return parsed as Record<string, unknown>;
};

const runBuiltinCommand = (command: BuiltinCommand, params: Parameters<BuiltinCommandHandler>[0]) => (
  isInfoCommand(command) ? runInfoCommand(command, params) : runAdminCommand(command, params)
);

const nonEmpty = (values: ChatCommandArguments): ChatCommandArguments | undefined => (
  Object.keys(values).length > 0 ? values : undefined
);

type DefinitionExecution = {
  definition: ChatCommandDefinition;
  argumentInput: string | ChatCommandArguments;
  requiredRole: UserRole;
  commandPath: number[];
  user: ChatUser;
  ownerId: string;
  executionMetadata?: CommandExecutionMetadata;
  runtimeContext: Record<string, unknown>;
  // Stored commands can have default values; event actions cannot.
  commandId?: number;
  // Built-in commands called from templates send their later messages here.
  chat: ChatPort;
};

const executeDefinition = async ({
  definition,
  argumentInput,
  requiredRole,
  commandPath,
  user,
  ownerId,
  executionMetadata,
  runtimeContext,
  commandId,
  chat,
}: DefinitionExecution): Promise<string> => {
  const argumentsByName = typeof argumentInput === 'string'
    ? parseChatCommandArguments(definition, argumentInput)
    : argumentInput;
  const [positionalArgumentName] = getChatCommandPositionalArgumentNames(definition);
  const lookupValue = positionalArgumentName ? argumentsByName[positionalArgumentName] : undefined;
  const voidDefaults = commandId !== undefined && Object.keys(argumentsByName).length === 0
    ? await getChatCommandDefaultValues(commandId, CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP)
    : undefined;
  const lookupDefaults = commandId !== undefined
    && typeof lookupValue === 'string'
    && lookupValue.trim().toLowerCase() !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP
    ? await getChatCommandDefaultValues(commandId, lookupValue)
    : undefined;
  if (
    lookupDefaults?.result !== undefined
    && Object.keys(argumentsByName).length === 1
    && typeof lookupValue === 'string'
  ) {
    return lookupDefaults.result;
  }
  const defaultBodyValues = { ...voidDefaults?.body, ...lookupDefaults?.body };
  const defaultArgumentValues = { ...voidDefaults?.arguments, ...lookupDefaults?.arguments };
  // Only the command the user ran is at depth 1; its nested commands do not replace its arguments.
  if (
    executionMetadata
    && commandPath.length === (executionMetadata.argumentsDepth ?? 1)
    && getChatCommandArgumentNames(definition).length > 0
  ) {
    executionMetadata.commandArguments = { ...defaultArgumentValues, ...argumentsByName };
  }
  // Telemetry reports the request of the command; commands without one report what their
  // nested commands requested.
  const metadata = definition.request ? executionMetadata : undefined;
  if (metadata) {
    metadata.definition = definition;
    metadata.parameters = { ...defaultArgumentValues, ...argumentsByName };
  }

  try {
    return await executeChatCommandDefinition(definition, argumentsByName, {
      resolveCommandReference: async (alias, referencedArguments, forwardAllArguments) => {
        const referencedCommand = getChatCommand(ownerId, alias);
        if (!referencedCommand) throw new Error(`Request body references an unknown command "${alias}".`);
        if (!areCommandRolesCompatible(requiredRole, referencedCommand.requiredRole)) {
          throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
        }
        if (!userHasAccess(user, referencedCommand.requiredRole)) {
          throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
        }
        const childArgumentNames = new Set(getChatCommandArgumentNames(referencedCommand.definition));
        const childArguments = forwardAllArguments
          ? Object.fromEntries(
            Object.entries(referencedArguments).filter(([name]) => childArgumentNames.has(name)),
          )
          : referencedArguments;
        return executeStoredChatCommand(
          chat,
          referencedCommand,
          childArguments,
          user,
          ownerId,
          commandPath,
          undefined,
          runtimeContext,
        );
      },
      defaultBodyValues: nonEmpty(defaultBodyValues),
      defaultArgumentValues: nonEmpty(defaultArgumentValues),
      observeResult: (result) => {
        if (!metadata) return;
        if (result.response !== undefined) metadata.endpointResponse = result.response;
        if (result.error !== undefined) metadata.endpointError = result.error;
      },
      runtimeContext: typeof argumentInput === 'string'
        ? { ...runtimeContext, VALUE: sanitizeChatMessageText(argumentInput) }
        : runtimeContext,
      resolveDefaultBodyValues: commandId === undefined
        ? undefined
        : async (resolvedValue) => (await getChatCommandDefaultValues(commandId, resolvedValue))?.body,
      resolveTemplateCommand: createTemplateCommandResolver(
        chat,
        requiredRole,
        commandPath,
        user,
        ownerId,
        definition.request ? undefined : executionMetadata,
        runtimeContext,
      ),
    });
  } catch (error) {
    if (metadata && metadata.endpointError === undefined) {
      metadata.endpointError = {
        message: error instanceof Error ? error.message : 'Request execution failed.',
      };
    }
    throw error;
  }
};

const executeStoredChatCommand = async (
  chat: ChatPort,
  chatCommand: ChatCommand,
  argumentInput: string | ChatCommandArguments,
  user: ChatUser,
  ownerId: string,
  commandPath: number[] = [],
  executionMetadata?: CommandExecutionMetadata,
  runtimeContext: Record<string, unknown> = {},
): Promise<string> => {
  if (!Object.prototype.hasOwnProperty.call(runtimeContext, 'TIMESTAMP')) {
    runtimeContext = { ...runtimeContext, TIMESTAMP: Date.now() };
  }
  if (!Object.prototype.hasOwnProperty.call(runtimeContext, 'BROADCASTER')) {
    runtimeContext = { ...runtimeContext, BROADCASTER: getBroadcasterUsername() };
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

  return executeDefinition({
    definition: chatCommand.definition,
    argumentInput,
    requiredRole: chatCommand.requiredRole,
    commandPath: [...commandPath, chatCommand.id],
    user,
    ownerId,
    executionMetadata,
    runtimeContext,
    commandId: chatCommand.id,
    chat,
  });
};

const createTemplateCommandResolver = (
  chat: ChatPort,
  parentRole: UserRole,
  commandPath: number[],
  user: ChatUser,
  ownerId: string,
  executionMetadata: CommandExecutionMetadata | undefined,
  runtimeContext: Record<string, unknown>,
): TemplateCommandResolver => async (alias, rawArguments, renderValue, options) => {
  const normalizedAlias = `!${alias.replace(/^!/, '').toLowerCase()}`;
  const argumentsText = rawArguments === CHAT_EVENT_DATA_ARGUMENT
    ? ''
    : rawArguments
      ? await renderValue(rawArguments)
      : '';
  const eventMetadata: CommandExecutionMetadata | undefined = options?.withEvent
    ? { argumentsDepth: commandPath.length + 1 }
    : undefined;
  const notifyNestedCommand = async (response: unknown) => {
    if (!eventMetadata) return;
    const text = String(response ?? '');
    await notifyCommandExecuted(
      { command: normalizedAlias, value: argumentsText, user },
      text ? [text] : [],
      eventMetadata,
      'command',
    );
    if (executionMetadata && !executionMetadata.definition && eventMetadata.definition) {
      const { definition, parameters, endpointResponse, endpointError } = eventMetadata;
      Object.assign(executionMetadata, { definition, parameters, endpointResponse, endpointError });
    }
  };
  if (isBuiltinCommand(normalizedAlias)) {
    // Channel options are only changed by the broadcaster in the chat.
    if (isChannelSettingsCommand(normalizedAlias)) throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
    const response = await runTemplateBuiltinCommand(chat, normalizedAlias, argumentsText, user);
    await refreshListTemplateData(ownerId, runtimeContext);
    await notifyNestedCommand(response);
    return response;
  }

  const nestedCommand = getChatCommand(ownerId, normalizedAlias);
  if (!nestedCommand) throw new Error(`Unknown stored command reference "${normalizedAlias}".`);
  if (!areCommandRolesCompatible(parentRole, nestedCommand.requiredRole)) {
    throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
  }
  if (!userHasAccess(user, nestedCommand.requiredRole)) {
    throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
  }
  const response = await executeStoredChatCommand(
    chat,
    nestedCommand,
    argumentsText,
    user,
    ownerId,
    commandPath,
    eventMetadata ?? executionMetadata,
    runtimeContext,
  );
  await notifyNestedCommand(response);
  return response;
};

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
 * Built-in commands called from a stored command template are authorized by that command: only the
 * broadcaster, or moderators they allowed, can create stored commands, and the viewer's access to
 * the command itself was already checked. This lets viewer commands such as !unirme write to a
 * list. What the command says while it runs becomes the template value, such as the true or false
 * of the list commands; anything it says after it finishes goes to the chat.
 */
const runTemplateBuiltinCommand = async (
  chat: ChatPort,
  command: BuiltinCommand,
  value: string,
  user: ChatUser,
): Promise<string> => {
  const captured: string[] = [];
  let capturing = true;
  const capturingChat: ChatPort = {
    say: async (channel, message) => {
      if (!capturing) return chat.say(channel, message);
      captured.push(message);
    },
  };
  try {
    await runBuiltinCommand(command, { chat: capturingChat, value, user });
  } finally {
    capturing = false;
  }
  return captured.join(' ');
};

/**
 * Runs a chat command. Returns false when the command did not run because it is unknown, is a
 * subcommand, or the user lacks permission; overlays are not notified of those.
 */
const executeCommandInternal = async (
  { chat, channel, user, command, value }: ExecuteCommandParams,
  executionMetadata: CommandExecutionMetadata,
): Promise<boolean> => {
  if (isBuiltinCommand(command)) {
    // Event and timer actions run as the broadcaster, so they pass this check.
    if (!userHasAccess(user, getRequiredBuiltinRole(command))) {
      chat.say(channel, ACTION_NOT_ALLOWED);
      logger.info(`BOT: ${ACTION_NOT_ALLOWED}`);
      return false;
    }
    await runBuiltinCommand(command, { chat, value, user });
    return true;
  }

  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const chatCommand = getChatCommand(ownerId, command);
  if (!chatCommand) return false;
  if (chatCommand.isSubcommand) return false;

  if (!userHasAccess(user, chatCommand.requiredRole)) {
    chat.say(channel, ACTION_NOT_ALLOWED);
    return false;
  }

  let formattedResponse: string | undefined;
  try {
    const data = parseCommandData(value);
    formattedResponse = await executeStoredChatCommand(
      chat,
      chatCommand,
      data ? {} : value,
      user,
      ownerId,
      [],
      executionMetadata,
      {
        USER: {
          username: user.username,
          displayName: user.displayName || user.username,
          id: user.id,
          isMod: user.isMod,
          isVip: user.isVip,
          isSub: user.isSubscriber,
          isBroadcaster: getUserRole(user) === UserRole.BROADCASTER,
        },
        VALUE: sanitizeChatMessageText(value),
        STREAM_IS_ONLINE: Stream.shared.isOnline,
        ...(data ? { [CHAT_COMMAND_DATA_KEY]: data } : {}),
      } satisfies TemplateRuntimeContext,
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown endpoint error.';
    logger.error(`Failed to execute chat command "${command}": ${errorMessage}`);
    chat.say(
      channel,
      error instanceof ChatCommandPermissionError || error instanceof InvalidCommandDataError
        ? error.message
        : 'Could not run the command.',
    );
    return true;
  }

  if (!formattedResponse) return true;
  const sanitizedResponse = sanitizeChatMessageText(formattedResponse);
  if (!sanitizedResponse) return true;

  logger.info(`BOT: ${sanitizedResponse}`);

  for (const message of splitChatMessage(sanitizedResponse)) {
    chat.say(channel, message);
  }
  return true;
};

export const executeCommand = async (params: ExecuteCommandParams): Promise<string[]> => {
  const { chat, command } = params;
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const storedCommand = getChatCommand(ownerId, command);
  if (!isBuiltinCommand(command) && !storedCommand) return [];

  const responses: string[] = [];
  const observedChat: ChatPort = {
    say: (channel, message) => {
      responses.push(message);
      return chat.say(channel, message);
    },
  };
  const executionMetadata: CommandExecutionMetadata = {};
  let executed = true;

  try {
    executed = await executeCommandInternal({
      ...params,
      chat: observedChat,
    }, executionMetadata);
  } finally {
    if (executed) await notifyCommandExecuted(params, responses, executionMetadata);
  }
  return responses;
};

const notifyCommandExecuted = async (
  { command, value, user }: Pick<ExecuteCommandParams, 'command' | 'value' | 'user'>,
  responses: string[],
  executionMetadata: CommandExecutionMetadata,
  source: 'chat' | 'command' = 'chat',
): Promise<void> => {
  let inputData: unknown;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) inputData = parsed;
  } catch {
    // Non-JSON command input is represented as request parameters or raw input below.
  }
  await sendEventCommandExecuted({
    command: `!${command.replace(/^!/, '').toLowerCase()}`,
    source,
    data: inputData ?? executionMetadata.commandArguments ?? executionMetadata.parameters ?? {
      input: value,
      username: user.username,
    },
    response: responses.join(' | '),
    ...(await getRequestTelemetry(executionMetadata)),
  });
};

export type ChatEventActionResult = {
  endpointResponse?: unknown;
  endpointError?: unknown;
  response?: string;
};

const getRequestTelemetry = async (
  executionMetadata: CommandExecutionMetadata,
): Promise<ChatEventActionResult> => {
  const { definition, endpointResponse, endpointError } = executionMetadata;
  if (!definition?.request) return {};
  return {
    ...(endpointResponse !== undefined
      ? { endpointResponse: await getChatCommandEndpointTelemetryData(definition.response, endpointResponse) }
      : {}),
    ...(endpointError !== undefined
      ? {
        endpointError: await getChatCommandEndpointTelemetryData(
          definition.request.error,
          endpointError,
          'ENDPOINT_ERROR',
        ),
      }
      : {}),
  };
};

export const sendEventActionResponse = (
  chat: ChatPort,
  channel: string,
  response: string,
): void => {
  const sanitizedResponse = sanitizeChatMessageText(response).replace(/@{2,}/g, '@');
  if (!sanitizedResponse.trim()) return;
  for (const message of splitChatMessage(sanitizedResponse)) {
    chat.say(channel, message);
  }
};

/** Event and timer actions run as the broadcaster, on behalf of the user in the event. */
const getEventCommandUser = (runtimeContext: Record<string, unknown>): ChatUser => {
  const user = runtimeContext.USER && typeof runtimeContext.USER === 'object'
    ? runtimeContext.USER as Record<string, unknown>
    : {};
  const username = typeof user.username === 'string' ? user.username : '';
  return {
    id: '',
    username: username.toLowerCase(),
    displayName: typeof user.displayName === 'string' ? user.displayName : username,
    isBroadcaster: true,
    isMod: false,
    isVip: false,
    isSubscriber: false,
  };
};

/** Event and timer actions created with url=(...) are stored as a command definition. */
const parseActionDefinition = (action: string): ChatCommandDefinition | undefined => {
  if (!action.startsWith('{"')) return undefined;
  return parseChatCommandDefinition(action);
};

export const executeChatEventAction = async (params: {
  chat: ChatPort;
  channel: string;
  action: string;
  runtimeContext: Record<string, unknown>;
  sendResponse?: boolean;
}): Promise<ChatEventActionResult> => {
  const respond = (response: string): void => {
    if (params.sendResponse !== false) sendEventActionResponse(params.chat, params.channel, response);
  };
  const action = params.action.trim();
  if (!action) return {};
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const user = getEventCommandUser(params.runtimeContext);
  const executionMetadata: CommandExecutionMetadata = {};
  const runtimeValue = typeof params.runtimeContext.VALUE === 'string'
    ? sanitizeChatMessageText(params.runtimeContext.VALUE)
    : '';

  const commandMatch = /^\{\s*command\s*=\s*\(\s*!([a-z0-9]+)(?:\s+([\s\S]*?))?\s*\)\s*\}$/i.exec(action);
  if (commandMatch) {
    const alias = `!${commandMatch[1].toLowerCase()}`;
    const rawArguments = commandMatch[2]?.trim() || '';
    const forwardsEventData = !rawArguments || rawArguments === CHAT_EVENT_DATA_ARGUMENT;
    const eventValue = forwardsEventData
      ? runtimeValue
      : await renderChatCommandTemplate(
        rawArguments,
        params.runtimeContext,
        createTemplateCommandResolver(
          params.chat,
          UserRole.BROADCASTER,
          [],
          user,
          ownerId,
          undefined,
          params.runtimeContext,
        ),
      );
    const chatCommand = getChatCommand(ownerId, alias);

    if (chatCommand) {
      const response = await executeStoredChatCommand(
        params.chat,
        chatCommand,
        forwardsEventData ? {} : eventValue,
        user,
        ownerId,
        [],
        executionMetadata,
        params.runtimeContext,
      );
      respond(response);
      return { ...(await getRequestTelemetry(executionMetadata)), response };
    } else if (isBuiltinCommand(alias) && !isChannelSettingsCommand(alias)) {
      if (params.sendResponse === false) {
        const response = await runTemplateBuiltinCommand(params.chat, alias, eventValue, user);
        return { ...(await getRequestTelemetry(executionMetadata)), response };
      }
      await executeCommandInternal({
        chat: params.chat,
        channel: params.channel,
        user,
        command: alias,
        value: eventValue,
      }, executionMetadata);
    } else {
      throw new Error(`Event action references unknown command "${alias}".`);
    }
    return getRequestTelemetry(executionMetadata);
  }

  const definition = parseActionDefinition(action) || { response: action };
  const response = await executeDefinition({
    definition,
    argumentInput: {},
    requiredRole: UserRole.BROADCASTER,
    commandPath: [],
    user,
    ownerId,
    executionMetadata,
    runtimeContext: params.runtimeContext,
    chat: params.chat,
  });
  respond(response);
  return { ...(await getRequestTelemetry(executionMetadata)), response };
};
