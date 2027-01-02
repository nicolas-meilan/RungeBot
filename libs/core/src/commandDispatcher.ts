import logger from './utils/logger';
import { CHAT_NAME_SOURCE } from './domain/names';

import { sanitizeChatMessageText, splitChatMessage } from './utils/chatMessage';
import { ChatPort, ChatUser } from './domain/chat';
import { ChannelContext, CommandExecutedEvent, DelayedResponse } from './domain/channel';

import {
  ACTION_NOT_ALLOWED,
  AllowedRoles,
  allowedRolesFromRequiredRole,
  getUserRoles,
  areAllowedRolesCompatible,
  isBroadcasterUser,
  userHasAccess,
} from './actions/userRoles';

import { runAdminCommand } from './actions/adminCommands';
import { runListCommandFromFunction } from './actions/listCommands';
import { runInfoCommand } from './actions/infoCommands';
import { BuiltinCommandHandler } from './actions/type';
import {
  ChatCommand,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
} from './domain/commands';
import {
  ChatCommandArgumentError,
  ChatCommandArguments,
  ChatCommandDefinition,
  CommandSideOutput,
  createCommandSideOutput,
  executeChatCommandDefinition,
  getChatCommandArgumentNames,
  getChatCommandEndpointTelemetryData,
  getChatCommandPositionalArgumentNames,
  parseChatCommandArguments,
  parseChatCommandDefinition,
  parseChatCommandInput,
  renderChatCommandTemplate,
  TemplateCommandResolver,
} from './services/chatCommandExecutor';
import {
  RUNTIME_VARIABLES,
  CHAT_COMMAND_DATA_KEY,
  CHAT_EVENT_DATA_ARGUMENT,
  TemplateRuntimeContext,
} from './configuration/chatCommandVariables';

import {
  BuiltinCommand,
  isBuiltinCommand,
  isChannelSettingsCommand,
  isInfoCommand,
  isListCommand,
} from './configuration/builtinCommands';
import type { DiscordConfig } from './domain/discord';
import { protectMentions } from './services/discordMentions';
import { commandOverlayTriggers } from './services/overlayTriggers';
import { showsOwnCounter, type TemplateCounters } from './services/commandCounters';
import { findMentionedUser } from './utils/mentionedUser';
import { isCommandCoolingDown, startCommandCooldown } from './services/commandCooldowns';
import { COMMAND_PREFIX } from './configuration/commandPrefix';
import { isMusicCommand } from './configuration/musicCommands';
import { runMusicCommand } from './services/music/musicChat';

export type ExecuteCommandParams = {
  chat: ChatPort;
  channel: ChannelContext;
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

/** Who can run a command: a built-in by its role, a stored one by its roles. */
export const getCommandAllowedRoles = (command: string, channel: ChannelContext): AllowedRoles | undefined => {
  const builtinRole = channel.repos.channelSettings.getBuiltinCommandRequiredRole(channel.id, command);
  if (builtinRole) return allowedRolesFromRequiredRole(builtinRole);
  return channel.repos.chatCommands.getChatCommand(channel.id, command)?.allowedRoles;
};

const getBuiltinAllowedRoles = (command: string, channel: ChannelContext): AllowedRoles => {
  const requiredRole = channel.repos.channelSettings.getBuiltinCommandRequiredRole(channel.id, command);
  if (!requiredRole) throw new Error(`Built-in command "${command}" has no configured permission role.`);
  return allowedRolesFromRequiredRole(requiredRole);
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
  allowedRoles: AllowedRoles;
  commandPath: number[];
  user: ChatUser;
  channel: ChannelContext;
  executionMetadata?: CommandExecutionMetadata;
  runtimeContext: Record<string, unknown>;
  // Stored commands can have default values; event actions cannot.
  commandId?: number;
  // Built-in commands called from templates send their later messages here.
  chat: ChatPort;
  output: CommandSideOutput;
};

const executeDefinition = async ({
  definition,
  argumentInput,
  allowedRoles,
  commandPath,
  user,
  channel,
  executionMetadata,
  runtimeContext,
  commandId,
  chat,
  output,
}: DefinitionExecution): Promise<string> => {
  const argumentsByName = typeof argumentInput === 'string'
    ? parseChatCommandArguments(definition, argumentInput)
    : argumentInput;
  const [positionalArgumentName] = getChatCommandPositionalArgumentNames(definition);
  const lookupValue = positionalArgumentName ? argumentsByName[positionalArgumentName] : undefined;
  const voidDefaults = commandId !== undefined && Object.keys(argumentsByName).length === 0
    ? await channel.repos.chatCommands.getChatCommandDefaultValues(commandId, CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP)
    : undefined;
  const lookupDefaults = commandId !== undefined
    && typeof lookupValue === 'string'
    && lookupValue.trim().toLowerCase() !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP
    ? await channel.repos.chatCommands.getChatCommandDefaultValues(commandId, lookupValue)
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

  const context = typeof argumentInput === 'string'
    ? { ...runtimeContext, VALUE: sanitizeChatMessageText(argumentInput) }
    : runtimeContext;
  // An event that hands its data over has the message of the viewer there: only an @ names somebody.
  const isCommandText = typeof argumentInput === 'string' || !(RUNTIME_VARIABLES.EVENT_NAME in runtimeContext);
  const mentionedUser = commandId === undefined
    ? undefined
    : findMentionedUser(String(context.VALUE ?? ''), { firstWord: isCommandText }) ?? user.displayName ?? user.username;

  try {
    return await executeChatCommandDefinition(definition, argumentsByName, {
      resolveCommandReference: async (alias, referencedArguments, forwardAllArguments) => {
        const referencedCommand = channel.repos.chatCommands.getChatCommand(channel.id, alias);
        if (!referencedCommand) throw new Error(`Request body references an unknown command "${alias}".`);
        if (!areAllowedRolesCompatible(allowedRoles, referencedCommand.allowedRoles)) {
          throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
        }
        if (!userHasAccess(user, referencedCommand.allowedRoles, channel)) {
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
          channel,
          commandPath,
          undefined,
          runtimeContext,
          output,
        );
      },
      defaultBodyValues: nonEmpty(defaultBodyValues),
      defaultArgumentValues: nonEmpty(defaultArgumentValues),
      observeResult: (result) => {
        if (!metadata) return;
        if (result.response !== undefined) metadata.endpointResponse = result.response;
        if (result.error !== undefined) metadata.endpointError = result.error;
      },
      runtimeContext: mentionedUser === undefined ? context : { ...context, MENTIONED_USER: mentionedUser },
      resolveDefaultBodyValues: commandId === undefined
        ? undefined
        : async (resolvedValue) => (await channel.repos.chatCommands.getChatCommandDefaultValues(commandId, resolvedValue))?.body,
      resolveTemplateCommand: createTemplateCommandResolver(
        chat,
        allowedRoles,
        commandPath,
        user,
        channel,
        definition.request ? undefined : executionMetadata,
        runtimeContext,
        output,
      ),
      channel,
      http: channel.http,
      output,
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

/**
 * Adds {CHATTERS} when the template names it: it costs a request to the platform. Whoever used the command
 * (or did what the event is about) is left out; in timers and expirations USER is only the broadcaster.
 */
const withChatters = async (
  template: string,
  runtimeContext: Record<string, unknown>,
  channel: ChannelContext,
): Promise<Record<string, unknown>> => {
  if (!template.includes(RUNTIME_VARIABLES.CHATTERS) || RUNTIME_VARIABLES.CHATTERS in runtimeContext) return runtimeContext;
  const { username, displayName } = (runtimeContext.USER ?? {}) as Partial<ChatUser>;
  const isAutomatic = RUNTIME_VARIABLES.TIMER_NAME in runtimeContext || RUNTIME_VARIABLES.LIST_NAME in runtimeContext;
  const chatters = (await channel.chatters.get()).filter((chatter) => (
    isAutomatic || (chatter.username !== username?.toLowerCase() && chatter.displayName !== displayName)
  ));
  return {
    ...runtimeContext,
    CHATTERS: {
      count: chatters.length,
      username: chatters.map((chatter) => chatter.username),
      displayName: chatters.map((chatter) => chatter.displayName),
    },
  };
};

/** Adds {COUNTER} when the template names it. A command that shows its own adds one first, once per run. */
const withCounters = async (
  template: string,
  runtimeContext: Record<string, unknown>,
  channel: ChannelContext,
  commandId?: number,
): Promise<Record<string, unknown>> => {
  if (!template.includes(RUNTIME_VARIABLES.COUNTER)) return runtimeContext;
  const own = commandId !== undefined && showsOwnCounter(template)
    ? await channel.repos.chatCommands.incrementChatCommandCounter(commandId)
    : undefined;
  return {
    ...runtimeContext,
    COUNTER: { own, of: (alias) => channel.repos.chatCommands.getChatCommand(channel.id, alias)?.counter } satisfies TemplateCounters,
  };
};

const executeStoredChatCommand = async (
  chat: ChatPort,
  chatCommand: ChatCommand,
  argumentInput: string | ChatCommandArguments,
  user: ChatUser,
  channel: ChannelContext,
  commandPath: number[] = [],
  executionMetadata: CommandExecutionMetadata | undefined,
  runtimeContext: Record<string, unknown>,
  output: CommandSideOutput,
): Promise<string> => {
  if (!Object.prototype.hasOwnProperty.call(runtimeContext, 'TIMESTAMP')) {
    runtimeContext = { ...runtimeContext, TIMESTAMP: Date.now() };
  }
  if (!Object.prototype.hasOwnProperty.call(runtimeContext, 'BROADCASTER')) {
    runtimeContext = { ...runtimeContext, BROADCASTER: channel.broadcaster.twitchUsername };
  }
  if (!Object.prototype.hasOwnProperty.call(runtimeContext, 'LIST')) {
    runtimeContext = { ...runtimeContext, LIST: await channel.repos.chatLists.getChatListTemplateData(channel.id) };
  }
  runtimeContext = await withChatters(JSON.stringify(chatCommand.definition), runtimeContext, channel);
  if (commandPath.includes(chatCommand.id)) {
    throw new Error('Stored chat command contains a subcommand cycle.');
  }
  if (commandPath.length >= 5) {
    throw new Error('Stored chat command exceeded the subcommand depth limit.');
  }
  runtimeContext = await withCounters(JSON.stringify(chatCommand.definition), runtimeContext, channel, chatCommand.id);

  return executeDefinition({
    definition: chatCommand.definition,
    argumentInput,
    allowedRoles: chatCommand.allowedRoles,
    commandPath: [...commandPath, chatCommand.id],
    user,
    channel,
    executionMetadata,
    runtimeContext,
    commandId: chatCommand.id,
    chat,
    output,
  });
};

const createTemplateCommandResolver = (
  chat: ChatPort,
  parentRoles: AllowedRoles,
  commandPath: number[],
  user: ChatUser,
  channel: ChannelContext,
  executionMetadata: CommandExecutionMetadata | undefined,
  runtimeContext: Record<string, unknown>,
  output: CommandSideOutput,
): TemplateCommandResolver => async (alias, rawArguments, renderValue, options) => {
  const normalizedAlias = `!${alias.replace(/^!/, '').toLowerCase()}`;
  if (options?.listArguments) {
    // A list function: authorized by the command that uses it, like a list built-in called from a template.
    if (!isListCommand(normalizedAlias)) throw new Error(`"${normalizedAlias}" is not a list function.`);
    const response = String(await runListCommandFromFunction(channel, normalizedAlias, options.listArguments));
    await refreshListTemplateData(channel, runtimeContext);
    return response;
  }
  const argumentsText = rawArguments === CHAT_EVENT_DATA_ARGUMENT
    ? ''
    : rawArguments
      ? await renderValue(rawArguments)
      : '';
  const eventMetadata: CommandExecutionMetadata | undefined = options?.withEvent
    ? { argumentsDepth: commandPath.length + 1 }
    : undefined;
  const nestedOutput = eventMetadata ? createCommandSideOutput() : output;
  const notifyNestedCommand = async (response: unknown) => {
    if (!eventMetadata) return;
    const text = String(response ?? '');
    await notifyCommandExecuted(
      { channel, command: normalizedAlias, value: argumentsText, user },
      text ? [text] : [],
      eventMetadata,
      nestedOutput,
      'command',
    );
    scheduleLaterResponses(chat, channel, nestedOutput);
    if (executionMetadata && !executionMetadata.definition && eventMetadata.definition) {
      const { definition, parameters, endpointResponse, endpointError } = eventMetadata;
      Object.assign(executionMetadata, { definition, parameters, endpointResponse, endpointError });
    }
  };
  if (isBuiltinCommand(normalizedAlias)) {
    // Channel options are only changed by the broadcaster in the chat.
    if (isChannelSettingsCommand(normalizedAlias)) throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
    const response = await runTemplateBuiltinCommand(chat, channel, normalizedAlias, argumentsText, user);
    await refreshListTemplateData(channel, runtimeContext);
    await notifyNestedCommand(response);
    return response;
  }

  const nestedCommand = channel.repos.chatCommands.getChatCommand(channel.id, normalizedAlias);
  if (!nestedCommand) throw new Error(`Unknown stored command reference "${normalizedAlias}".`);
  if (!areAllowedRolesCompatible(parentRoles, nestedCommand.allowedRoles)) {
    throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
  }
  if (!userHasAccess(user, nestedCommand.allowedRoles, channel)) {
    throw new ChatCommandPermissionError(ACTION_NOT_ALLOWED);
  }
  const response = await executeStoredChatCommand(
    chat,
    nestedCommand,
    argumentsText,
    user,
    channel,
    commandPath,
    eventMetadata ?? executionMetadata,
    runtimeContext,
    nestedOutput,
  );
  await notifyNestedCommand(response);
  return response;
};

/**
 * Keeps {LIST...} in sync after a list primitive runs inside a template. The LIST object is
 * mutated in place because rendering contexts are shallow copies that share this reference.
 */
const refreshListTemplateData = async (channel: ChannelContext, runtimeContext: Record<string, unknown>): Promise<void> => {
  const current = runtimeContext.LIST;
  if (!current || typeof current !== 'object') return;
  const fresh = await channel.repos.chatLists.getChatListTemplateData(channel.id);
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
  channel: ChannelContext,
  command: BuiltinCommand,
  value: string,
  user: ChatUser,
): Promise<string> => {
  const captured: string[] = [];
  let capturing = true;
  const capturingChat: ChatPort = {
    say: async (target, message) => {
      if (!capturing) return chat.say(target, message);
      captured.push(message);
    },
  };
  try {
    await runBuiltinCommand(command, { chat: capturingChat, channel, value, user });
  } finally {
    capturing = false;
  }
  return captured.join(' ');
};

/** {USER...}: whoever wrote the message. */
const getUserTemplateData = (user: ChatUser, channel: ChannelContext) => ({
  username: user.username,
  displayName: user.displayName || user.username,
  id: user.id,
  isMod: user.isMod,
  isVip: user.isVip,
  isSub: user.isSubscriber,
  isBroadcaster: isBroadcasterUser(user, channel),
});

/**
 * Runs a chat command. Returns false when the command did not run because it is unknown, is a
 * subcommand, or the user lacks permission; overlays are not notified of those.
 */
const executeCommandInternal = async (
  { chat, channel, user, command, value }: ExecuteCommandParams,
  executionMetadata: CommandExecutionMetadata,
  output: CommandSideOutput,
): Promise<boolean> => {
  if (isBuiltinCommand(command)) {
    // Event and timer actions run as the broadcaster, so they pass this check.
    if (!userHasAccess(user, getBuiltinAllowedRoles(command, channel), channel)) {
      chat.say(channel.name, ACTION_NOT_ALLOWED);
      logger.info(`BOT: ${ACTION_NOT_ALLOWED}`);
      return false;
    }
    await runBuiltinCommand(command, { chat, channel, value, user });
    return true;
  }

  const chatCommand = channel.repos.chatCommands.getChatCommand(channel.id, command);
  if (!chatCommand) return false;
  if (chatCommand.isSubcommand) return false;

  if (!userHasAccess(user, chatCommand.allowedRoles, channel)) {
    chat.say(channel.name, ACTION_NOT_ALLOWED);
    logger.info(`Command ${command} rejected: the user's roles (${[...getUserRoles(user, channel)].join(', ')}) are not allowed.`);
    return false;
  }

  let formattedResponse: string | undefined;
  try {
    const data = parseCommandData(value);
    formattedResponse = await executeStoredChatCommand(
      chat,
      chatCommand,
      data ? {} : parseChatCommandInput(chatCommand.definition, value),
      user,
      channel,
      [],
      executionMetadata,
      {
        USER: getUserTemplateData(user, channel),
        VALUE: sanitizeChatMessageText(value),
        STREAM_IS_ONLINE: channel.stream.isOnline,
        ...(data ? { [CHAT_COMMAND_DATA_KEY]: data } : {}),
      } satisfies TemplateRuntimeContext,
      output,
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown endpoint error.';
    logger.error(`Failed to execute chat command "${command}": ${errorMessage}`);
    chat.say(
      channel.name,
      error instanceof ChatCommandPermissionError
        || error instanceof InvalidCommandDataError
        || error instanceof ChatCommandArgumentError
        ? error.message
        : 'Could not run the command.',
    );
    return true;
  }

  scheduleLaterResponses(chat, channel, output);
  if (!formattedResponse) return true;
  const sanitizedResponse = sanitizeChatMessageText(formattedResponse);
  if (!sanitizedResponse) return true;

  logger.info(`BOT: ${sanitizedResponse}`);

  for (const message of splitChatMessage(sanitizedResponse)) {
    chat.say(channel.name, message);
  }
  return true;
};

export const executeCommand = async (params: ExecuteCommandParams): Promise<string[]> => {
  const { chat, channel, command } = params;
  if (!command.startsWith(COMMAND_PREFIX)) return [];
  const storedCommand = channel.repos.chatCommands.getChatCommand(channel.id, command);
  // No stored command has the name of a music command that is on (the use cases do not let it).
  const isMusic = !storedCommand && isMusicCommand(command);
  if (!isBuiltinCommand(command) && !storedCommand && !isMusic) return [];
  // During its cooldown a command does nothing, not even answer; mods and the broadcaster skip it.
  const cooldownCommand = isBuiltinCommand(command) ? undefined : storedCommand;
  const skipsCooldown = params.user.isMod || isBroadcasterUser(params.user, channel);
  if (cooldownCommand && !skipsCooldown && isCommandCoolingDown(channel, cooldownCommand)) {
    logger.info(`Command ${command} is in its cooldown.`);
    return [];
  }

  const responses: string[] = [];
  const observedChat: ChatPort = {
    say: (target, message) => {
      responses.push(message);
      return chat.say(target, message);
    },
  };
  const executionMetadata: CommandExecutionMetadata = {};
  const output = createCommandSideOutput();
  let executed = true;

  try {
    executed = isMusic
      ? await runMusicCommand({ ...params, chat: observedChat })
      : await executeCommandInternal({
        ...params,
        chat: observedChat,
      }, executionMetadata, output);
  } finally {
    if (executed && cooldownCommand) startCommandCooldown(channel, cooldownCommand);
    if (executed) await notifyCommandExecuted(params, responses, executionMetadata, output);
  }
  return responses;
};

const notifyCommandExecuted = async (
  { channel, command, value, user }: Pick<ExecuteCommandParams, 'channel' | 'command' | 'value' | 'user'>,
  responses: string[],
  executionMetadata: CommandExecutionMetadata,
  output: CommandSideOutput,
  source: 'chat' | 'command' = 'chat',
): Promise<void> => {
  let inputData: unknown;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) inputData = parsed;
  } catch {
    // Non-JSON command input is represented as request parameters or raw input below.
  }
  await channel.overlay.commandExecuted({
    command: `!${command.replace(/^!/, '').toLowerCase()}`,
    overlayTriggers: commandOverlayTriggers(channel, command),
    source,
    data: inputData ?? executionMetadata.commandArguments ?? executionMetadata.parameters ?? {
      input: value,
      username: user.username,
    },
    user,
    commandValue: value,
    response: responses.join(' | '),
    ...getSideOutputTelemetry(output),
    ...(await getRequestTelemetry(executionMetadata)),
  });
};

export type ChatEventActionResult = {
  endpointResponse?: unknown;
  endpointError?: unknown;
  response?: string;
  silentResponse?: string;
  delayedResponses?: DelayedResponse[];
};

const getSideOutputTelemetry = (
  output: CommandSideOutput,
): Pick<CommandExecutedEvent, 'silentResponse' | 'delayedResponses'> => ({
  ...(output.silent.length > 0 ? { silentResponse: output.silent.join(' | ') } : {}),
  ...(output.delayed.length > 0 ? { delayedResponses: output.delayed } : {}),
});

/** The messages that wait, and what goes to Discord. */
const scheduleLaterResponses = (chat: ChatPort, channel: ChannelContext, { delayed, discord }: CommandSideOutput): void => {
  for (const { delaySeconds, ...post } of discord) {
    if (delaySeconds) setTimeout(() => channel.discord.post(post), delaySeconds * 1000).unref();
    else channel.discord.post(post);
  }
  for (const { delaySeconds, text } of delayed) {
    setTimeout(() => {
      logger.info(`BOT: ${text}`);
      sendEventActionResponse(chat, channel, text);
    }, delaySeconds * 1000).unref();
  }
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
  channel: ChannelContext,
  response: string,
): void => {
  const sanitizedResponse = sanitizeChatMessageText(response).replace(/@{2,}/g, '@');
  if (!sanitizedResponse.trim()) return;
  for (const message of splitChatMessage(sanitizedResponse)) {
    chat.say(channel.name, message);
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

/** Event, timer, and reaction actions created with url=(...) are stored as a command definition. */
const parseActionDefinition = (action: string): ChatCommandDefinition | undefined => {
  if (!action.startsWith('{"')) return undefined;
  return parseChatCommandDefinition(action);
};

export const executeChatEventAction = async (params: {
  chat: ChatPort;
  channel: ChannelContext;
  action: string;
  runtimeContext: Record<string, unknown>;
  sendResponse?: boolean;
  /** What the event posts in Discord. */
  discord?: DiscordConfig;
}): Promise<ChatEventActionResult> => {
  const action = params.action.trim();
  const { channel, discord } = params;
  if (!action && !discord?.message) return {};
  const templates = `${action} ${discord?.message ?? ''}`;
  const runtimeContext = await withCounters(templates, await withChatters(templates, params.runtimeContext, channel), channel);
  const user = getEventCommandUser(runtimeContext);
  const executionMetadata: CommandExecutionMetadata = {};
  const output = createCommandSideOutput();
  /** For an action that is not a definition of its own: the message of Discord, or what the chat got. */
  const postBeside = async (response: string): Promise<void> => {
    if (!discord) return;
    if (discord.message) {
      await executeDefinition({
        definition: { response: '', discord },
        argumentInput: {},
        allowedRoles: [],
        commandPath: [],
        user,
        channel,
        runtimeContext,
        chat: params.chat,
        output,
      });
      return;
    }
    const text = protectMentions().forDiscord(response).trim();
    if (text) output.discord.push({ channelId: discord.channelId, channelName: discord.channelName, delaySeconds: 0, text });
  };
  const finish = async (response: string): Promise<ChatEventActionResult> => {
    if (params.sendResponse !== false) sendEventActionResponse(params.chat, channel, response);
    scheduleLaterResponses(params.chat, channel, output);
    return { ...getSideOutputTelemetry(output), ...(await getRequestTelemetry(executionMetadata)), response };
  };
  const runtimeValue = typeof runtimeContext.VALUE === 'string'
    ? sanitizeChatMessageText(runtimeContext.VALUE)
    : '';

  const commandMatch = new RegExp(`^\\{\\s*command\\s*=\\s*\\(\\s*!(${CHAT_NAME_SOURCE})(?:\\s+([\\s\\S]*?))?\\s*\\)\\s*\\}$`, 'i').exec(action);
  if (commandMatch) {
    const alias = `!${commandMatch[1].toLowerCase()}`;
    const rawArguments = commandMatch[2]?.trim() || '';
    const forwardsEventData = !rawArguments || rawArguments === CHAT_EVENT_DATA_ARGUMENT;
    const eventValue = forwardsEventData
      ? runtimeValue
      : await renderChatCommandTemplate(
        rawArguments,
        runtimeContext,
        createTemplateCommandResolver(
          params.chat,
          [],
          [],
          user,
          channel,
          undefined,
          runtimeContext,
          output,
        ),
      );
    const chatCommand = channel.repos.chatCommands.getChatCommand(channel.id, alias);

    if (chatCommand) {
      const response = await executeStoredChatCommand(
        params.chat,
        chatCommand,
        forwardsEventData ? {} : eventValue,
        user,
        channel,
        [],
        executionMetadata,
        runtimeContext,
        output,
      );
      await postBeside(response);
      return finish(response);
    } else if (isBuiltinCommand(alias) && !isChannelSettingsCommand(alias)) {
      if (params.sendResponse === false) {
        const response = await runTemplateBuiltinCommand(params.chat, channel, alias, eventValue, user);
        await postBeside(response);
        scheduleLaterResponses(params.chat, channel, output);
        return { ...(await getRequestTelemetry(executionMetadata)), response };
      }
      await executeCommandInternal({
        chat: params.chat,
        channel,
        user,
        command: alias,
        value: eventValue,
      }, executionMetadata, output);
      await postBeside('');
      scheduleLaterResponses(params.chat, channel, output);
    } else {
      throw new Error(`Event action references unknown command "${alias}".`);
    }
    return getRequestTelemetry(executionMetadata);
  }

  const definition = { ...(parseActionDefinition(action) || { response: action }), ...(discord ? { discord } : {}) };
  const response = await executeDefinition({
    definition,
    argumentInput: {},
    // Only the broadcaster: event and timer actions run with the broadcaster's permissions.
    allowedRoles: [],
    commandPath: [],
    user,
    channel,
    executionMetadata,
    runtimeContext: runtimeContext,
    chat: params.chat,
    output,
  });
  return finish(response);
};

/**
 * Runs the action of a reaction as whoever wrote the message: unlike an event's, it can only run the commands
 * that person can use. Returns false when they cannot. It tells the overlay nothing: only the commands it
 * calls with {withevent=(...)} do.
 */
export const executeChatReactionAction = async ({ chat, channel, user, action, value }: {
  chat: ChatPort;
  channel: ChannelContext;
  user: ChatUser;
  action: string;
  /** What the message says after the phrase. */
  value: string;
}): Promise<boolean> => {
  const runtimeContext = await withCounters(action, await withChatters(action, {
    USER: getUserTemplateData(user, channel),
    VALUE: sanitizeChatMessageText(value),
    STREAM_IS_ONLINE: channel.stream.isOnline,
    BROADCASTER: channel.broadcaster.twitchUsername,
    TIMESTAMP: Date.now(),
    LIST: await channel.repos.chatLists.getChatListTemplateData(channel.id),
  } satisfies TemplateRuntimeContext, channel), channel);
  const output = createCommandSideOutput();
  try {
    const response = await executeDefinition({
      definition: parseActionDefinition(action) || { response: action },
      argumentInput: {},
      // No roles to compare with: what each command it calls allows is checked against the user.
      allowedRoles: [],
      commandPath: [],
      user,
      channel,
      runtimeContext,
      chat,
      output,
    });
    sendEventActionResponse(chat, channel, response);
  } catch (error) {
    if (error instanceof ChatCommandPermissionError) return false;
    throw error;
  }
  scheduleLaterResponses(chat, channel, output);
  return true;
};
