import { normalizeDiscordConfig } from './discord';
import { UserRole, normalizeAllowedRoles } from '../actions/userRoles';
import { isChatName } from '../domain/names';
import { getBuiltinCommands } from '../configuration/builtinCommands';
import { stripCommandPrefix } from '../configuration/commandPrefix';
import {
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
  ChatCommand,
  ChatCommandDefaultValueEntry,
  ChatCommandError,
  NewChatCommand,
  RemoveChatCommandResult,
} from '../domain/commands';
import type { ChatCommandRepository, CommandPermissionRepository, GiveawayRepository, MusicRepository } from '../domain/ports';
import { musicReservedNames } from './music';
import {
  ChatCommandDefinition,
  COMMAND_DELIMITER,
  getChatCommandArgumentNames,
  getChatCommandBodyDefaultValues,
  getChatCommandPositionalArgumentNames,
  validateChatCommandDefinition,
} from '../services/chatCommandExecutor';
import { isCommandCounter, MAX_COMMAND_COUNTER } from '../services/commandCounters';
import { sanitizeChatMessageText } from '../utils/chatMessage';

type DefaultValues = Record<string, string | string[]>;

const reservedAliases = new Set(getBuiltinCommands().map((alias) => alias.trim().toLowerCase().replace(/^!/, '')));

/** Whether an alias (lowercase, without !) belongs to a built-in command. */
export const isBuiltinChatCommandAlias = (alias: string): boolean => reservedAliases.has(alias);

/** Lowercase, without the leading !: only letters and numbers. */
export const normalizeChatCommandAlias = (alias: string): string => {
  const normalized = stripCommandPrefix(alias.trim().toLowerCase());
  if (!isChatName(normalized)) {
    throw new ChatCommandError(`The alias "${alias}" is not valid.`);
  }
  return normalized;
};

export const sanitizeChatCommandDefaultText = (value: string): string => sanitizeChatMessageText(value)
  .replace(/\s+/g, ' ')
  .trim();

export const normalizeChatCommandDefaultLookup = (value: string): string =>
  sanitizeChatCommandDefaultText(value).toLowerCase();

const normalizeDescription = (description: string): string => sanitizeChatMessageText(description).replace(/\s+/g, ' ').trim();

const normalizeDefaultTargetField = (rawTargetField: string): string => {
  const targetField = normalizeChatCommandDefaultLookup(rawTargetField);
  if (
    targetField !== CHAT_COMMAND_DEFAULT_RESULT_FIELD
    && targetField !== CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD
    && !/^[a-z][a-z0-9_]*$/.test(targetField)
  ) {
    throw new ChatCommandError('The default value field is not valid.');
  }
  return targetField;
};

const normalizeDefaultValues = (values: DefaultValues): DefaultValues => {
  const entries = Object.entries(values).map(([rawField, rawValue]) => {
    const field = normalizeDefaultTargetField(rawField);
    if (field === CHAT_COMMAND_DEFAULT_RESULT_FIELD) {
      throw new ChatCommandError('The internal response field is reserved.');
    }
    const normalizeValue = (value: unknown): string => {
      if (typeof value !== 'string') {
        throw new ChatCommandError('Default values must be text.');
      }
      const normalized = sanitizeChatCommandDefaultText(sanitizeChatMessageText(value).trim());
      if (!normalized || normalized.length > 500) {
        throw new ChatCommandError('Default values must have between 1 and 500 characters.');
      }
      return normalized;
    };
    const rawValues = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (rawValues.some((value) => typeof value !== 'string')) {
      throw new ChatCommandError('Default values must be text.');
    }
    const sanitizedInput = rawValues.map((value) => sanitizeChatMessageText(value).trim());
    if (sanitizedInput.some((value) => !value)) {
      throw new ChatCommandError('Default values must have between 1 and 500 characters.');
    }
    const value = Array.isArray(rawValue)
      ? sanitizedInput.map(normalizeValue)
      : normalizeValue(sanitizedInput[0]);
    if (Array.isArray(value) && value.length === 0) {
      throw new ChatCommandError('Default value arrays cannot be empty.');
    }
    return [field, value] as const;
  });
  if (entries.length === 0) throw new ChatCommandError('Add at least one default value.');
  return Object.fromEntries(entries);
};

/** Default values as the chat gives them: positional, optionally for one request body field. */
export type ChatCommandDefaultValueInput = {
  alias: string;
  /** A request body field; without it, the whole response of a single-argument command. */
  targetField?: string;
  lookupValue: string;
  values: Array<string | string[]>;
};

/** Stored commands of a channel: the rules shared by the chat, the CLI, and the API. */
export interface CommandService {
  /** Fails, with what is wrong, when a command like this could not be saved (its aliases may still be taken). */
  checkCommand: (command: ChatCommandChanges) => void;
  getCommand: (channelId: number, alias: string) => ChatCommand | undefined;
  addCommand: (channelId: number, rawAliases: string[], definition: ChatCommandDefinition, description?: string, allowedRoles?: readonly string[], isSubcommand?: boolean) => Promise<ChatCommand>;
  /** Replaces the aliases, definition, description, role, and subcommand flag of the command with that alias; its defaults stay. */
  updateCommand: (channelId: number, rawAlias: string, changes: ChatCommandChanges) => Promise<ChatCommand>;
  updateDescription: (channelId: number, rawAlias: string, description: string) => Promise<ChatCommand>;
  /** Gives the counter of a command another number, 0 to start again. */
  setCounter: (channelId: number, rawAlias: string, counter: number) => Promise<ChatCommand>;
  /** Removes one alias; the command goes too when it has no other. Undefined when the alias does not exist. */
  removeCommand: (channelId: number, rawAlias: string) => Promise<RemoveChatCommandResult | undefined>;
  /** Stores the default values of one lookup key, replacing the previous ones of that field. */
  setDefaultValues: (channelId: number, rawAlias: string, rawTargetField: string, rawLookupValue: string, rawValues: DefaultValues) => Promise<void>;
  /** setDefaultValues from the positional values of the chat, matched to the command's arguments or body fields. */
  addDefaultValue: (channelId: number, input: ChatCommandDefaultValueInput) => Promise<void>;
  /** Removes the defaults of a command, optionally only of one field or lookup key. Returns how many. */
  removeDefaultValues: (channelId: number, rawAlias: string, rawTargetField?: string, rawLookupValue?: string) => Promise<number>;
  /** Every default value of the command with that alias, one per field and lookup key. */
  getDefaultValues: (channelId: number, rawAlias: string) => Promise<ChatCommandDefaultValueEntry[]>;
}

/** A whole command as the panel edits it. */
export type ChatCommandChanges = {
  aliases: string[];
  definition: ChatCommandDefinition;
  description?: string;
  /** Who can run it, each role on its own; default everyone. BROADCASTER is dropped (they always can). */
  allowedRoles?: readonly string[];
  isSubcommand?: boolean;
};

export const createCommandService = ({ chatCommands, permissions, music, giveaways }: {
  chatCommands: ChatCommandRepository;
  permissions: CommandPermissionRepository;
  music: Pick<MusicRepository, 'getSettings' | 'getDisabledShortcuts'>;
  giveaways: Pick<GiveawayRepository, 'getCurrent'>;
}): CommandService => {
  const requireCommand = (channelId: number, rawAlias: string): ChatCommand => {
    const command = chatCommands.getChatCommand(channelId, rawAlias);
    if (!command) throw new ChatCommandError(`Command ${rawAlias} not found.`);
    return command;
  };

  const normalizeCommand = ({
    aliases: rawAliases,
    definition,
    description = '',
    allowedRoles: rawAllowedRoles = [UserRole.BASIC],
    isSubcommand = false,
  }: ChatCommandChanges): NewChatCommand => {
    const aliases = rawAliases.map(normalizeChatCommandAlias);
    if (!Array.isArray(rawAllowedRoles)) throw new ChatCommandError('The permission is not valid.');
    const allowedRoles = normalizeAllowedRoles(rawAllowedRoles.map((rawRole) => {
      const role = typeof rawRole === 'string' ? rawRole.trim().toUpperCase() : '';
      if (!permissions.isCommandPermissionRole(role)) throw new ChatCommandError('The permission is not valid.');
      return role;
    }));
    if (typeof isSubcommand !== 'boolean') {
      throw new ChatCommandError('The subcommand flag is not valid.');
    }
    // The default separator is not stored, so a definition read back with it saves as it was.
    // Likewise no cooldown (0) is not stored.
    const { argumentSeparator, cooldownSeconds, discord, ...rest } = definition;
    const normalizedDefinition: ChatCommandDefinition = {
      ...rest,
      ...(argumentSeparator !== undefined && argumentSeparator !== COMMAND_DELIMITER ? { argumentSeparator } : {}),
      ...(cooldownSeconds ? { cooldownSeconds } : {}),
      response: sanitizeChatMessageText(definition.response).trim(),
      ...(discord ? { discord: normalizeDiscordConfig(discord) } : {}),
    };
    try {
      validateChatCommandDefinition(normalizedDefinition);
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid command definition.');
    }
    if (aliases.length === 0 || new Set(aliases).size !== aliases.length) {
      throw new ChatCommandError('Give unique command aliases.');
    }
    if (!normalizedDefinition.response && !normalizedDefinition.discord?.message) throw new ChatCommandError('The response cannot be empty.');
    const reservedAlias = aliases.find(isBuiltinChatCommandAlias);
    if (reservedAlias) throw new ChatCommandError(`${reservedAlias} is reserved for a built-in command.`);

    return {
      aliases,
      definition: normalizedDefinition,
      description: normalizeDescription(description),
      allowedRoles,
      isSubcommand,
    };
  };

  /** While the music is on its names are not free, nor is the one people write to join a giveaway that goes on. */
  const withFreeAliases = async (channelId: number, command: NewChatCommand): Promise<NewChatCommand> => {
    const reserved = await musicReservedNames(music, channelId);
    const taken = command.aliases.find((alias) => reserved.includes(alias));
    if (taken) throw new ChatCommandError(`!${taken} is a music command. Use another name, or turn it off in Music.`);
    const joins = (await giveaways.getCurrent(channelId))?.command;
    if (joins !== undefined && command.aliases.includes(joins)) {
      throw new ChatCommandError(`!${joins} is the command to join the current giveaway. Use another name, or finish the giveaway first.`);
    }
    return command;
  };

  const addCommand: CommandService['addCommand'] = async (channelId, aliases, definition, description, allowedRoles, isSubcommand) => (
    chatCommands.addChatCommand(channelId, await withFreeAliases(channelId, normalizeCommand({ aliases, definition, description, allowedRoles, isSubcommand })))
  );

  const updateCommand: CommandService['updateCommand'] = async (channelId, rawAlias, changes) => {
    const command = requireCommand(channelId, rawAlias);
    return chatCommands.updateChatCommand(channelId, command.id, await withFreeAliases(channelId, normalizeCommand(changes)));
  };

  const updateDescription: CommandService['updateDescription'] = async (channelId, rawAlias, description) => {
    const command = requireCommand(channelId, rawAlias);
    const normalizedDescription = normalizeDescription(description);
    if (!normalizedDescription) throw new ChatCommandError('The description cannot be empty.');
    return chatCommands.updateChatCommandDescription(command.id, normalizedDescription);
  };

  const setCounter: CommandService['setCounter'] = async (channelId, rawAlias, counter) => {
    const command = requireCommand(channelId, rawAlias);
    if (!isCommandCounter(counter)) {
      throw new ChatCommandError(`The counter must be a whole number between 0 and ${MAX_COMMAND_COUNTER}.`);
    }
    return chatCommands.setChatCommandCounter(command.id, counter);
  };

  const removeCommand: CommandService['removeCommand'] = async (channelId, rawAlias) => {
    const alias = normalizeChatCommandAlias(rawAlias);
    if (isBuiltinChatCommandAlias(alias)) {
      throw new ChatCommandError(`${alias} is a built-in command and cannot be removed.`);
    }
    return chatCommands.removeChatCommand(channelId, alias);
  };

  const setDefaultValues: CommandService['setDefaultValues'] = async (channelId, rawAlias, rawTargetField, rawLookupValue, rawValues) => {
    const command = requireCommand(channelId, rawAlias);
    const targetField = normalizeDefaultTargetField(rawTargetField);
    const lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
    if (!lookupValue || lookupValue.length > 500) {
      throw new ChatCommandError('The lookup key must have between 1 and 500 characters.');
    }
    let values: DefaultValues;
    if (targetField === CHAT_COMMAND_DEFAULT_RESULT_FIELD) {
      const result = rawValues[CHAT_COMMAND_DEFAULT_RESULT_FIELD];
      if (typeof result !== 'string') {
        throw new ChatCommandError('Single-argument commands need a single response value.');
      }
      const normalizedResult = sanitizeChatCommandDefaultText(result);
      if (!normalizedResult || normalizedResult.length > 500) {
        throw new ChatCommandError('The default response must have between 1 and 500 characters.');
      }
      values = { [CHAT_COMMAND_DEFAULT_RESULT_FIELD]: normalizedResult };
    } else if (targetField === CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD) {
      if (lookupValue !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP) {
        throw new ChatCommandError('Argument values are only saved with VOID_ARGUMENTS.');
      }
      const requiredArguments = getChatCommandPositionalArgumentNames(command.definition);
      const normalizedValues = normalizeDefaultValues(rawValues);
      if (
        requiredArguments.length === 0
        || requiredArguments.length !== Object.keys(normalizedValues).length
        || requiredArguments.some((name) => typeof normalizedValues[name] !== 'string')
      ) {
        throw new ChatCommandError('VOID_ARGUMENTS needs one value for each required argument, in the command order.');
      }
      values = Object.fromEntries(requiredArguments.map((name) => [name, normalizedValues[name]]));
    } else {
      values = normalizeDefaultValues(rawValues);
    }
    await chatCommands.saveChatCommandDefaultValue(command.id, targetField, lookupValue, values);
  };

  const addDefaultValue: CommandService['addDefaultValue'] = async (channelId, { alias, targetField, lookupValue, values }) => {
    const command = chatCommands.getChatCommand(channelId, alias);
    if (!command) throw new ChatCommandError(`Command !${alias} not found.`);
    const { definition } = command;
    if (lookupValue.toLowerCase() === CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP) {
      if (targetField) throw new ChatCommandError('VOID_ARGUMENTS does not accept .field.');
      const requiredArguments = getChatCommandPositionalArgumentNames(definition);
      if (
        requiredArguments.length === 0
        || requiredArguments.length !== values.length
        || values.some((argument) => Array.isArray(argument))
      ) {
        throw new ChatCommandError('VOID_ARGUMENTS needs one value for each required argument, in the command order.');
      }
      const argumentValues: DefaultValues = {};
      requiredArguments.forEach((name, index) => {
        const argument = values[index];
        if (typeof argument !== 'string') throw new ChatCommandError('VOID_ARGUMENTS only accepts single text values.');
        argumentValues[name] = argument;
      });
      return setDefaultValues(channelId, alias, CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD, lookupValue, argumentValues);
    }
    if (targetField) {
      let bodyValues: DefaultValues;
      try {
        bodyValues = getChatCommandBodyDefaultValues(definition, targetField, values);
      } catch (error) {
        throw new ChatCommandError(error instanceof Error ? error.message : 'The default values are not valid.');
      }
      return setDefaultValues(channelId, alias, targetField, lookupValue, bodyValues);
    }
    const argumentNames = getChatCommandArgumentNames(definition);
    const requiredArguments = getChatCommandPositionalArgumentNames(definition);
    if (argumentNames.length !== 1 || requiredArguments.length !== 1 || typeof values[0] !== 'string') {
      throw new ChatCommandError('Without .field, the command must have a single argument and a single response value.');
    }
    return setDefaultValues(channelId, alias, CHAT_COMMAND_DEFAULT_RESULT_FIELD, lookupValue, { [CHAT_COMMAND_DEFAULT_RESULT_FIELD]: values[0] });
  };

  const removeDefaultValues: CommandService['removeDefaultValues'] = async (channelId, rawAlias, rawTargetField, rawLookupValue) => {
    const command = requireCommand(channelId, rawAlias);
    let lookupValue: string | undefined;
    if (rawLookupValue !== undefined) {
      lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
      if (!lookupValue) throw new ChatCommandError('The lookup key is not valid.');
    }
    return chatCommands.removeChatCommandDefaultValues(command.id, {
      ...(rawTargetField ? { targetField: normalizeDefaultTargetField(rawTargetField) } : {}),
      ...(lookupValue !== undefined ? { lookupValue } : {}),
    });
  };

  return {
    getCommand: (channelId, alias) => chatCommands.getChatCommand(channelId, alias),
    checkCommand: (command) => { normalizeCommand(command); },
    addCommand,
    updateCommand,
    updateDescription,
    setCounter,
    removeCommand,
    setDefaultValues,
    addDefaultValue,
    removeDefaultValues,
    getDefaultValues: async (channelId, rawAlias) => chatCommands.getChatCommandDefaults(requireCommand(channelId, rawAlias).id),
  };
};
