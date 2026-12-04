import {
  ADMIN_COMMANDS,
  AdminCommand,
  isBuiltinCommand,
  isChannelSettingsCommand,
} from '../configuration/builtinCommands';
import { getChannelSettings, setAllowModAdminCommands } from '../db/channelSettings';
import { getChatEventSourceType } from '../configuration/chatEvents';
import logger from '../utils/logger';
import { BuiltinCommandHandler } from './type';
import { getCommandHelp, getUsageMessage } from '../configuration/commandDescriptions';
import { UserRole } from './userRoles';
import { parseCommandPermissionRole } from '../db/commandPermissions';
import {
  addChatCommand,
  addChatCommandDefaultValue,
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
  ChatCommandError,
  getChatCommand,
  getConfiguredChatCommandOwnerTwitchId,
  removeChatCommandDefaultValue,
  removeChatCommand,
  updateChatCommandDescription,
} from '../db/chatCommands';
import { addChatEvent, ChatEventError, removeChatEvent } from '../db/chatEvents';
import { addChatTimer, ChatTimerError, removeChatTimer } from '../db/chatTimers';
import { reloadChatTimers } from '../services/chatTimers';
import {
  addUniqueChatListItem,
  ChatListExpirationChange,
  cleanChatList,
  removeChatList,
  removeChatListItem,
  saveChatList,
  setChatListAvailability,
  updateChatListItem,
} from '../db/chatLists';
import {
  CHAT_EVENT_DATA_ARGUMENT,
} from '../configuration/chatCommandVariables';
import {
  ChatCommandDefinition,
  getChatCommandArgumentNames,
  getChatCommandBodyDefaultValues,
  getChatCommandPositionalArgumentNames,
  parseChatCommandRequestDirective,
  validateChatCommandDefinition,
  splitTopLevelCommandSections,
} from '../services/chatCommandExecutor';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { getBroadcasterUsername } from '../config/activeChannel';

const findCommandPermission = (value?: string): UserRole | undefined => parseCommandPermissionRole(
  (value || 'BASIC')
    .trim()
    .replace(/^(?:permission|role)\s*[:=]\s*/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase(),
);

const parseCommandPermission = (value?: string): UserRole => {
  const role = findCommandPermission(value);
  if (!role) {
    throw new ChatCommandError('Invalid permission. Use BASIC, SUBSCRIPTOR, VIP, MOD, BOT, or BROADCASTER.');
  }
  return role;
};

const isCommandOption = (value: string): boolean => {
  if (!value.trim()) return false;
  if (/^subcommand(?:\s*[:=]\s*(?:true|false))?$/i.test(value)) return true;
  if (/^(?:permission|role)\s*[:=]/i.test(value)) return true;
  return findCommandPermission(value) !== undefined;
};

const splitTrailingCommandOptions = (value: string): { response: string; options: string[] } => {
  let response = value.trim();
  const options: string[] = [];
  while (true) {
    const separatorIndex = response.lastIndexOf('/');
    if (separatorIndex < 0) break;
    const option = response.slice(separatorIndex + 1).trim();
    if (!isCommandOption(option)) break;
    options.unshift(option);
    response = response.slice(0, separatorIndex).trim();
  }
  return { response, options };
};

const parseAddCommand = (value: string): {
  aliases: string[];
  definition: ChatCommandDefinition;
  description: string;
  requiredRole: UserRole;
  isSubcommand: boolean;
} => {
  let aliasesText: string;
  let responseText: string;
  let optionSections: string[];
  const firstSeparatorIndex = value.indexOf('/');
  const startsWithEndpoint = firstSeparatorIndex >= 0
    && /^url\s*=/i.test(value.slice(firstSeparatorIndex + 1).trimStart());
  const descriptionMarker = startsWithEndpoint ? undefined : value.match(/\/\s*description\s*:\s*/i);
  if (descriptionMarker?.index !== undefined) {
    const prefix = value.slice(0, descriptionMarker.index);
    const responseSeparatorIndex = prefix.indexOf('/');
    if (responseSeparatorIndex < 0) throw new ChatCommandError('Separate the aliases from the response with /.');
    aliasesText = prefix.slice(0, responseSeparatorIndex).trim();
    const { response, options } = splitTrailingCommandOptions(prefix.slice(responseSeparatorIndex + 1));
    responseText = response;
    try {
      optionSections = [
        ...options,
        ...splitTopLevelCommandSections(value.slice(
          descriptionMarker.index + descriptionMarker[0].length,
        )),
      ];
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid command format.');
    }
  } else {
    let sections: string[];
    try {
      sections = splitTopLevelCommandSections(value);
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid command format.');
    }
    if (sections.length < 2) {
      throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_COMMAND));
    }
    [aliasesText, responseText] = sections;
    optionSections = sections.slice(2);
  }

  const descriptionParts: string[] = [];
  let permission: UserRole | undefined;
  let isSubcommand = false;
  let subcommandFlagWasSet = false;
  let argumentSeparator: string | undefined;
  let optionalArguments: string[] | undefined;

  for (const rawSection of optionSections) {
    const option = rawSection.trim();
    if (!option) continue;

    const separatorMatch = option.match(/^separator\s*=\s*(['"])([\s\S]*)\1$|^separator\s*=\s*(\S)$/i);
    if (separatorMatch) {
      if (argumentSeparator !== undefined) throw new ChatCommandError('The separator option is repeated.');
      argumentSeparator = separatorMatch[2] ?? separatorMatch[3];
      continue;
    }

    const optionalMatch = option.match(/^optional\s*=\s*([a-z0-9_,\s]+)$/i);
    if (optionalMatch) {
      if (optionalArguments) throw new ChatCommandError('The optional option is repeated.');
      optionalArguments = optionalMatch[1].split(',').map((name) => name.trim().toLowerCase()).filter(Boolean);
      continue;
    }

    const descriptionMatch = option.match(/^description\s*:\s*([\s\S]*)$/i);
    if (descriptionMatch) {
      if (descriptionMatch[1]) descriptionParts.push(descriptionMatch[1].trim());
      continue;
    }

    const subcommandMatch = option.match(/^subcommand(?:\s*[:=]\s*(true|false))?$/i);
    if (subcommandMatch) {
      if (subcommandFlagWasSet) throw new ChatCommandError('The subcommand option is repeated.');
      subcommandFlagWasSet = true;
      isSubcommand = subcommandMatch[1]?.toLowerCase() !== 'false';
      continue;
    }

    if (/^(?:permission|role)\s*[:=]/i.test(option)) {
      if (permission) throw new ChatCommandError('The permission is repeated.');
      permission = parseCommandPermission(option);
      continue;
    }

    const bareRole = findCommandPermission(option);
    if (!bareRole) {
      descriptionParts.push(option);
      continue;
    }
    if (permission) throw new ChatCommandError('The permission is repeated.');
    permission = bareRole;
  }

  const description = sanitizeChatMessageText(descriptionParts.join(' / '))
    .replace(/\s+/g, ' ')
    .trim();
  const aliases = aliasesText.split(',').map((alias) => alias.trim());
  if (!aliases.length || aliases.some((alias) => !alias) || !responseText) {
    throw new ChatCommandError('The aliases and the response are required.');
  }

  const requiredRole = permission || UserRole.BASIC;
  if (/^url\s*=/i.test(responseText)) {
    if (argumentSeparator !== undefined || optionalArguments) {
      throw new ChatCommandError('In a command with a request, separator and optional go inside url=(...).');
    }
    try {
      return {
        aliases,
        definition: parseChatCommandRequestDirective(responseText),
        description,
        requiredRole,
        isSubcommand,
      };
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid request definition.');
    }
  }

  const definition: ChatCommandDefinition = {
    response: responseText,
    ...(argumentSeparator !== undefined ? { argumentSeparator } : {}),
    ...(optionalArguments ? { optionalArguments } : {}),
  };
  try {
    validateChatCommandDefinition(definition);
  } catch (error) {
    throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid command definition.');
  }
  return { aliases, definition, description, requiredRole, isSubcommand };
};

const parseAddEvent = (value: string): {
  eventKey: string;
  sourceType: 'eventsub' | 'powerup';
  action: string;
  description: string;
} => {
  let sections: string[];
  try {
    sections = splitTopLevelCommandSections(value);
  } catch (error) {
    throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid event format.');
  }
  if (sections.length < 2 || sections.length > 3) {
    throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_EVENT));
  }

  const eventKey = sanitizeChatMessageText(sections[0] || '').trim();
  const action = sanitizeChatMessageText(sections[1] || '').trim();
  const description = sanitizeChatMessageText(sections[2] || '').trim();
  if (!eventKey || !action) throw new ChatCommandError('The event and its action are required.');

  const trigger = getChatEventSourceType(eventKey);
  return {
    ...trigger,
    action: normalizeChatAction(action),
    description,
  };
};

const parseAddTimer = (value: string): {
  name: string;
  minutes: string;
  action: string;
  description: string;
} => {
  let sections: string[];
  try {
    sections = splitTopLevelCommandSections(value);
  } catch (error) {
    throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid timer format.');
  }
  if (sections.length < 3 || sections.length > 4) {
    throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_TIMER));
  }
  const [name, minutes, action, description = ''] = sections.map((section) => sanitizeChatMessageText(section).trim());
  if (!name || !minutes || !action) throw new ChatCommandError('The timer name, minutes, and action are required.');
  return { name, minutes, action: normalizeChatAction(action), description };
};

const normalizeChatAction = (rawAction: string): string => {
  let action = rawAction;
  if (/^url\s*=/i.test(action)) {
    try {
      action = JSON.stringify(parseChatCommandRequestDirective(action));
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid request definition.');
    }
  } else if (/^\{\s*command\s*=\s*\(/i.test(action)) {
    const commandReferencePattern = new RegExp(
      `^\\{\\s*command\\s*=\\s*\\(\\s*!([a-z0-9]+)(?:\\s+([\\s\\S]*?))?\\s*\\)\\s*\\}$`,
      'i',
    );
    const commandMatch = commandReferencePattern.exec(action);
    if (!commandMatch) {
      throw new ChatCommandError(`Wrap the command call in {command=(...)}, for example {command=(!onsub ${CHAT_EVENT_DATA_ARGUMENT})}.`);
    }
    const alias = `!${commandMatch[1].toLowerCase()}`;
    const commandArguments = commandMatch[2]?.trim() || '';
    if (isChannelSettingsCommand(alias)) {
      throw new ChatCommandError(`${alias} can only be used from the chat.`);
    }
    const builtin = isBuiltinCommand(alias);
    if (!getChatCommand(getConfiguredChatCommandOwnerTwitchId(), alias) && !builtin) {
      throw new ChatCommandError(`Command ${alias} not found.`);
    }
    action = `{command=(${alias}${commandArguments ? ` ${commandArguments}` : ''})}`;
  } else if (action.startsWith('!')) {
    throw new ChatCommandError('Write command references as {command=(!alias arguments)}.');
  }
  return action;
};

const LIST_EXPIRATION_OFF = 'off';
const MAX_LIST_EXPIRATION_MINUTES = 366 * 24 * 60;
const LIST_DURATION_UNIT_MINUTES: Record<string, number> = { m: 1, h: 60, d: 24 * 60 };

const parseListDuration = (value: string): number => {
  const match = /^(\d+)\s*([mhd])$/i.exec(value.trim());
  const minutes = match ? Number(match[1]) * LIST_DURATION_UNIT_MINUTES[match[2].toLowerCase()] : NaN;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > MAX_LIST_EXPIRATION_MINUTES) {
    throw new ChatCommandError('The duration must be a number followed by m, h, or d (for example 30m, 12h, or 14d), up to 366 days.');
  }
  return minutes;
};

const parseAddList = (value: string): {
  name: string;
  initialItem?: unknown;
  expiration?: ChatListExpirationChange;
} => {
  const sections = splitTopLevelCommandSections(value);
  const name = sections[0]?.trim();
  if (!name) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_LIST));
  const rest = sections.slice(1).map((section) => section.trim());
  let initialItem: unknown;
  if (rest[0]?.startsWith('{')) {
    try { initialItem = JSON.parse(rest.shift()!); } catch { throw new ChatCommandError('The initial item must be a valid JSON object.'); }
  }
  if (rest.length > 2 || rest.some((section) => !section)) {
    throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_LIST));
  }
  const [duration, action] = rest;
  if (duration === undefined) return { name, initialItem };
  if (duration.toLowerCase() === LIST_EXPIRATION_OFF) {
    if (action !== undefined) throw new ChatCommandError('off cannot have an action.');
    return { name, initialItem, expiration: null };
  }
  return {
    name,
    initialItem,
    expiration: {
      minutes: parseListDuration(duration),
      action: action === undefined ? undefined : normalizeChatAction(sanitizeChatMessageText(action).trim()),
    },
  };
};

const parseDefaultValueParts = (value: string): {
  alias: string;
  targetField?: string;
  lookupValue: string;
  values: Array<string | string[]>;
} => {
  let sections: string[];
  try {
    sections = splitTopLevelCommandSections(value);
  } catch (error) {
    throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid default value format.');
  }
  if (sections.length < 3) {
    throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_COMMAND_DEFAULT_VALUE));
  }
  const targetMatch = sections[0].trim().match(/^!?([a-z0-9]+)(?:\.([a-z][a-z0-9_]*))?$/i);
  if (!targetMatch) throw new ChatCommandError('The command must be a valid alias, optionally followed by .field.');

  const parsePart = (rawPart: string, splitArray: boolean): string | string[] => {
    const part = rawPart.trim();
    const quoted = part.match(/^(['"])([\s\S]*)\1$/);
    const valuePart = sanitizeChatMessageText(
      quoted ? quoted[2].replace(/\\(['"])/g, '$1') : part,
    ).replace(/\s+/g, ' ').trim();
    if (!valuePart) throw new ChatCommandError('Default values cannot be empty.');
    if (!quoted && splitArray && valuePart.includes(',')) {
      const values = valuePart.split(',').map((item) => item.trim());
      if (values.some((item) => !item)) throw new ChatCommandError('Arrays cannot contain empty values.');
      return values;
    }
    return valuePart;
  };
  const lookupValue = parsePart(sections[1], false);
  if (Array.isArray(lookupValue)) throw new ChatCommandError('The lookup key must be a single value.');
  const values = sections.slice(2).map((part) => parsePart(part, true));
  const isVoidArguments = lookupValue.toLowerCase() === CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP;
  if (!targetMatch[2] && !isVoidArguments && (values.length !== 1 || Array.isArray(values[0]))) {
    throw new ChatCommandError('Without .field, the command must have a single argument and a single response value.');
  }
  return {
    alias: targetMatch[1],
    ...(targetMatch[2] ? { targetField: targetMatch[2] } : {}),
    lookupValue,
    values,
  };
};

const parseDefaultValueRemoval = (value: string): {
  alias: string;
  targetField?: string;
  lookupValue?: string;
} => {
  let sections: string[];
  try {
    sections = splitTopLevelCommandSections(value);
  } catch (error) {
    throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid format.');
  }
  if (sections.length > 2 || !sections[0]) {
    throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.REMOVE_DEFAULT_VALUE));
  }
  const targetMatch = sections[0].trim().match(/^!?([a-z0-9]+)(?:\.([a-z][a-z0-9_]*))?$/i);
  if (!targetMatch) throw new ChatCommandError('The command must be a valid alias, optionally followed by .field.');
  const lookupValue = sections[1]
    ? sanitizeChatMessageText(sections[1]).replace(/\s+/g, ' ').trim()
    : undefined;
  if (sections[1] && !lookupValue) throw new ChatCommandError('The lookup key is not valid.');
  return {
    alias: targetMatch[1],
    ...(targetMatch[2] ? { targetField: targetMatch[2] } : {}),
    ...(lookupValue ? { lookupValue } : {}),
  };
};

const parseCommandDescription = (value: string): { alias: string; description: string } => {
  let sections: string[];
  try {
    sections = splitTopLevelCommandSections(value);
  } catch (error) {
    throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid description format.');
  }
  const alias = sections[0]?.trim() || '';
  if (!/^!?[a-z0-9]+$/i.test(alias)) {
    throw new ChatCommandError('Give a valid command alias.');
  }
  const description = sanitizeChatMessageText(sections.slice(1).join(' / '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!description) throw new ChatCommandError('The description cannot be empty.');
  return { alias, description };
};

const addCommand: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const {
      aliases,
      definition,
      description,
      requiredRole,
      isSubcommand,
    } = parseAddCommand(value || '');
    const command = await addChatCommand(
      getConfiguredChatCommandOwnerTwitchId(),
      getBroadcasterUsername(),
      aliases,
      definition,
      description,
      requiredRole,
      isSubcommand,
    );
    chat.say(getBroadcasterUsername(), `Command added: ${command.aliases.map((alias) => `!${alias}`).join(' ')}`);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }

    logger.error('Failed to add chat command:', error);
    chat.say(getBroadcasterUsername(), 'Could not save the command because of an internal error.');
  }
};

const removeCommand: BuiltinCommandHandler = async ({ chat, value }) => {
  const aliases = (value || '').trim().split(/\s+/).filter(Boolean);
  if (aliases.length !== 1) {
    chat.say(getBroadcasterUsername(), getCommandHelp(ADMIN_COMMANDS.REMOVE_COMMAND));
    return;
  }

  try {
    const removed = await removeChatCommand(
      getConfiguredChatCommandOwnerTwitchId(),
      aliases[0],
    );
    if (!removed) {
      chat.say(getBroadcasterUsername(), `Alias ${aliases[0]} not found.`);
      return;
    }

    const displayedAlias = `!${removed.alias}`;
    const result = removed.valueDeleted
      ? `Alias removed: ${displayedAlias}. Its response was removed too because it had no other aliases.`
      : `Alias removed: ${displayedAlias}. Its response stays because it still has other aliases.`;
    chat.say(getBroadcasterUsername(), result);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }

    logger.error('Failed to remove chat command alias:', error);
    chat.say(getBroadcasterUsername(), 'Could not remove the alias because of an internal error.');
  }
};

const addCommandDescription: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const { alias, description } = parseCommandDescription(value || '');
    const command = await updateChatCommandDescription(
      getConfiguredChatCommandOwnerTwitchId(),
      alias,
      description,
    );
    chat.say(
      getBroadcasterUsername(),
      `Description updated for ${command.aliases.map((commandAlias) => `!${commandAlias}`).join(', ')}.`,
    );
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }

    logger.error('Failed to update chat command description:', error);
    chat.say(getBroadcasterUsername(), 'Could not update the description because of an internal error.');
  }
};

const addCommandDefaultValue: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const { alias, targetField, lookupValue, values } = parseDefaultValueParts(value || '');
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    const command = getChatCommand(ownerId, alias);
    if (!command) throw new ChatCommandError(`Command !${alias} not found.`);

    let storedValues: Record<string, string | string[]>;
    let storedTargetField: string;
    const { definition } = command;
    if (lookupValue.toLowerCase() === CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP) {
      if (targetField) {
        throw new ChatCommandError('VOID_ARGUMENTS does not accept .field.');
      }
      const requiredArguments = getChatCommandPositionalArgumentNames(definition);
      if (
        requiredArguments.length === 0
        || requiredArguments.length !== values.length
        || values.some((argument) => Array.isArray(argument))
      ) {
        throw new ChatCommandError('VOID_ARGUMENTS needs one value for each required argument, in the command order.');
      }
      storedValues = {};
      requiredArguments.forEach((name, index) => {
        const argument = values[index];
        if (typeof argument !== 'string') {
          throw new ChatCommandError('VOID_ARGUMENTS only accepts single text values.');
        }
        storedValues[name] = argument;
      });
      storedTargetField = CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD;
    } else if (targetField) {
      try {
        storedValues = getChatCommandBodyDefaultValues(
          definition,
          targetField,
          values,
        );
      } catch (error) {
        throw new ChatCommandError(error instanceof Error ? error.message : 'The default values are not valid.');
      }
      storedTargetField = targetField;
    } else {
      const argumentNames = getChatCommandArgumentNames(definition);
      const requiredArguments = getChatCommandPositionalArgumentNames(definition);
      if (argumentNames.length !== 1 || requiredArguments.length !== 1 || typeof values[0] !== 'string') {
        throw new ChatCommandError('Without .field, the command must have a single argument and a single response value.');
      }
      storedValues = { [CHAT_COMMAND_DEFAULT_RESULT_FIELD]: values[0] };
      storedTargetField = CHAT_COMMAND_DEFAULT_RESULT_FIELD;
    }

    await addChatCommandDefaultValue(
      ownerId,
      alias,
      storedTargetField,
      lookupValue,
      storedValues,
    );
    chat.say(getBroadcasterUsername(), `Default value added for !${alias} (${lookupValue}).`);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }
    logger.error('Failed to add chat command default value:', error);
    chat.say(getBroadcasterUsername(), 'Could not save the default value because of an internal error.');
  }
};

const removeDefaultValue: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const { alias, targetField, lookupValue } = parseDefaultValueRemoval(value || '');
    const removedCount = await removeChatCommandDefaultValue(
      getConfiguredChatCommandOwnerTwitchId(),
      alias,
      targetField,
      lookupValue,
    );
    if (removedCount === 0) {
      chat.say(getBroadcasterUsername(), `No default values found for !${alias}.`);
      return;
    }
    chat.say(getBroadcasterUsername(), `Removed ${removedCount} default value(s) from !${alias}.`);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }
    logger.error('Failed to remove chat command default value:', error);
    chat.say(getBroadcasterUsername(), 'Could not remove the default value because of an internal error.');
  }
};

const addEvent: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const event = parseAddEvent(value || '');
    const savedEvent = await addChatEvent(
      getConfiguredChatCommandOwnerTwitchId(),
      event.sourceType,
      event.eventKey,
      event.action,
      event.description,
    );
    chat.say(getBroadcasterUsername(), `Event added: ${savedEvent.eventKey}.`);
  } catch (error) {
    if (error instanceof ChatCommandError || error instanceof ChatEventError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }

    logger.error('Failed to add chat event:', error);
    chat.say(getBroadcasterUsername(), 'Could not save the event because of an internal error.');
  }
};

const removeEvent: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const eventKey = sanitizeChatMessageText(value || '').trim();
    if (!eventKey) throw new ChatEventError('Give the event to remove.');
    const { sourceType, eventKey: normalizedKey } = getChatEventSourceType(eventKey);
    await removeChatEvent(getConfiguredChatCommandOwnerTwitchId(), sourceType, normalizedKey);
    chat.say(getBroadcasterUsername(), `Event removed: ${normalizedKey}.`);
  } catch (error) {
    if (error instanceof ChatEventError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }
    logger.error('Failed to remove chat event:', error);
    chat.say(getBroadcasterUsername(), 'Could not remove the event because of an internal error.');
  }
};

const addTimer: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const timer = parseAddTimer(value || '');
    const savedTimer = await addChatTimer(
      getConfiguredChatCommandOwnerTwitchId(),
      timer.name,
      timer.minutes,
      timer.action,
      timer.description,
    );
    await reloadChatTimers();
    chat.say(getBroadcasterUsername(), `Timer added: ${savedTimer.name}, every ${savedTimer.intervalMinutes} min.`);
  } catch (error) {
    if (error instanceof ChatCommandError || error instanceof ChatTimerError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }
    logger.error('Failed to add chat timer:', error);
    chat.say(getBroadcasterUsername(), 'Could not save the timer because of an internal error.');
  }
};

const removeTimer: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const name = (value || '').trim();
    if (!name) throw new ChatTimerError('Give the timer to remove.');
    const removedName = await removeChatTimer(getConfiguredChatCommandOwnerTwitchId(), name);
    await reloadChatTimers();
    chat.say(getBroadcasterUsername(), `Timer removed: ${removedName}.`);
  } catch (error) {
    if (error instanceof ChatTimerError) {
      chat.say(getBroadcasterUsername(), error.message);
      return;
    }
    logger.error('Failed to remove chat timer:', error);
    chat.say(getBroadcasterUsername(), 'Could not remove the timer because of an internal error.');
  }
};

const addList: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const { name, initialItem, expiration } = parseAddList(value || '');
    const saved = await saveChatList(getConfiguredChatCommandOwnerTwitchId(), name, { initialItem, expiration });
    chat.say(getBroadcasterUsername(), String(saved));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(getBroadcasterUsername(), 'false'); return; }
    logger.error('Failed to create chat list:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const removeList: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const name = (value || '').trim();
    if (!name) throw new ChatCommandError('Give the list name.');
    const removed = await removeChatList(getConfiguredChatCommandOwnerTwitchId(), name);
    chat.say(getBroadcasterUsername(), String(removed));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(getBroadcasterUsername(), 'false'); return; }
    logger.error('Failed to remove chat list:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const addListItem: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const sections = splitTopLevelCommandSections(value || '');
    if (sections.length !== 2 || !sections[0]) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_LIST_ITEM));
    let item: unknown;
    try { item = JSON.parse(sections[1]); } catch { throw new ChatCommandError('The item must be a valid JSON object.'); }
    const inserted = await addUniqueChatListItem(getConfiguredChatCommandOwnerTwitchId(), sections[0], item);
    chat.say(getBroadcasterUsername(), String(inserted !== false));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(getBroadcasterUsername(), 'false'); return; }
    logger.error('Failed to add chat list item:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const updateListItem: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const sections = splitTopLevelCommandSections(value || '');
    if (sections.length !== 3 || !sections[0] || !sections[1]) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.UPDATE_LIST_ITEM));
    let changes: unknown;
    try { changes = JSON.parse(sections[2]); } catch { throw new ChatCommandError('The changes must be a valid JSON object.'); }
    const updated = await updateChatListItem(getConfiguredChatCommandOwnerTwitchId(), sections[0], sections[1], changes);
    chat.say(getBroadcasterUsername(), String(updated));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(getBroadcasterUsername(), 'false'); return; }
    logger.error('Failed to update chat list item:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const removeListItem: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const sections = splitTopLevelCommandSections(value || '');
    if (sections.length !== 2 || !sections[0] || !sections[1]) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.REMOVE_LIST_ITEM));
    const removed = await removeChatListItem(getConfiguredChatCommandOwnerTwitchId(), sections[0], sections[1]);
    chat.say(getBroadcasterUsername(), String(removed));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(getBroadcasterUsername(), 'false'); return; }
    logger.error('Failed to remove chat list item:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const cleanList: BuiltinCommandHandler = async ({ chat, value }) => {
  try {
    const name = (value || '').trim();
    if (!name) throw new ChatCommandError('Give the list name.');
    await cleanChatList(getConfiguredChatCommandOwnerTwitchId(), name);
    chat.say(getBroadcasterUsername(), 'true');
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(getBroadcasterUsername(), 'false'); return; }
    logger.error('Failed to clean chat list:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const turnListOn: BuiltinCommandHandler = async ({ chat, value }) => {
  const name = (value || '').trim();
  if (!name) { chat.say(getBroadcasterUsername(), 'false'); return; }
  try {
    chat.say(getBroadcasterUsername(), String(await setChatListAvailability(getConfiguredChatCommandOwnerTwitchId(), name, true)));
  } catch (error) {
    logger.error('Failed to activate chat list:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const turnListOff: BuiltinCommandHandler = async ({ chat, value }) => {
  const name = (value || '').trim();
  if (!name) { chat.say(getBroadcasterUsername(), 'false'); return; }
  try {
    chat.say(getBroadcasterUsername(), String(await setChatListAvailability(getConfiguredChatCommandOwnerTwitchId(), name, false)));
  } catch (error) {
    logger.error('Failed to deactivate chat list:', error);
    chat.say(getBroadcasterUsername(), 'false');
  }
};

const allowModsAdminCommands: BuiltinCommandHandler = async ({ chat, value }) => {
  const ownerId = getConfiguredChatCommandOwnerTwitchId();
  const option = (value || '').trim().toLowerCase();
  if (option !== 'on' && option !== 'off') {
    const state = getChannelSettings(ownerId).allowModAdminCommands ? 'on' : 'off';
    chat.say(getBroadcasterUsername(), `Moderators ${state === 'on' ? 'can' : 'cannot'} use the admin commands (${state}). Use ${ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS} on|off to change it.`);
    return;
  }
  try {
    await setAllowModAdminCommands(ownerId, option === 'on');
    chat.say(getBroadcasterUsername(), option === 'on'
      ? 'Done: moderators can now use the admin commands.'
      : 'Done: the admin commands are for the broadcaster only again.');
  } catch (error) {
    logger.error('Failed to change admin command permissions:', error);
    chat.say(getBroadcasterUsername(), 'Could not save the change because of an internal error.');
  }
};

const ADMIN_COMMAND_HANDLERS: Record<AdminCommand, BuiltinCommandHandler> = {
  [ADMIN_COMMANDS.ADD_COMMAND]: addCommand,
  [ADMIN_COMMANDS.REMOVE_COMMAND]: removeCommand,
  [ADMIN_COMMANDS.ADD_COMMAND_DESCRIPTION]: addCommandDescription,
  [ADMIN_COMMANDS.ADD_COMMAND_DEFAULT_VALUE]: addCommandDefaultValue,
  [ADMIN_COMMANDS.REMOVE_DEFAULT_VALUE]: removeDefaultValue,
  [ADMIN_COMMANDS.ADD_EVENT]: addEvent,
  [ADMIN_COMMANDS.REMOVE_EVENT]: removeEvent,
  [ADMIN_COMMANDS.ADD_TIMER]: addTimer,
  [ADMIN_COMMANDS.REMOVE_TIMER]: removeTimer,
  [ADMIN_COMMANDS.ADD_LIST]: addList,
  [ADMIN_COMMANDS.REMOVE_LIST]: removeList,
  [ADMIN_COMMANDS.ADD_LIST_ITEM]: addListItem,
  [ADMIN_COMMANDS.UPDATE_LIST_ITEM]: updateListItem,
  [ADMIN_COMMANDS.REMOVE_LIST_ITEM]: removeListItem,
  [ADMIN_COMMANDS.CLEAN_LIST]: cleanList,
  [ADMIN_COMMANDS.LIST_ON]: turnListOn,
  [ADMIN_COMMANDS.LIST_OFF]: turnListOff,
  [ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS]: allowModsAdminCommands,
};

export const runAdminCommand = (command: AdminCommand, params: Parameters<BuiltinCommandHandler>[0]) => (
  ADMIN_COMMAND_HANDLERS[command](params)
);
