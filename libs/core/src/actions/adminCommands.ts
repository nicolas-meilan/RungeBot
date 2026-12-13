import { ADMIN_COMMANDS, AdminCommand } from '../configuration/builtinCommands';
import { CHAT_NAME_SOURCE } from '../domain/names';
import { stripCommandPrefix } from '../configuration/commandPrefix';
import { getChatEventSourceType } from '../configuration/chatEvents';
import logger from '../utils/logger';
import { BuiltinCommandHandler } from './type';
import { getCommandHelp, getUsageMessage } from '../configuration/commandDescriptions';
import { UserRole } from './userRoles';
import { CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP, ChatCommandError } from '../domain/commands';
import { ChatEventError } from '../domain/events';
import { ChatTimerError } from '../domain/timers';
import { ChatListExpirationChange } from '../domain/lists';
import { ChannelContext } from '../domain/channel';
import {
  ChatCommandDefinition,
  parseChatCommandRequestDirective,
  validateChatCommandDefinition,
  splitTopLevelCommandSections,
} from '../services/chatCommandExecutor';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { MAX_LIST_EXPIRATION_MINUTES } from '../useCases/lists';

/** !alias or !alias.field, the target of a default value. */
const DEFAULT_VALUE_TARGET = new RegExp(`^(${CHAT_NAME_SOURCE})(?:\\.([a-z][a-z0-9_]*))?$`, 'i');

/** The roles of a permission option, such as MOD or role=sub,vip; undefined when any of them is not a role. */
const findCommandPermission = (channel: ChannelContext, value?: string): UserRole[] | undefined => {
  const names = (value || 'BASIC')
    .trim()
    .replace(/^(?:permission|role)\s*[:=]\s*/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .split(',')
    .map((name) => name.trim());
  const roles: UserRole[] = [];
  for (const name of names) {
    const role = name ? channel.repos.permissions.parseCommandPermissionRole(name) : undefined;
    if (!role) return undefined;
    roles.push(role);
  }
  return roles;
};

const parseCommandPermission = (channel: ChannelContext, value?: string): UserRole[] => {
  const roles = findCommandPermission(channel, value);
  if (!roles) {
    throw new ChatCommandError('Invalid permission. Use BASIC, SUBSCRIPTOR, VIP, MOD, BOT, or BROADCASTER, or several separated by commas.');
  }
  return roles;
};

const isCommandOption = (channel: ChannelContext, value: string): boolean => {
  if (!value.trim()) return false;
  if (/^subcommand(?:\s*[:=]\s*(?:true|false))?$/i.test(value)) return true;
  if (/^(?:permission|role)\s*[:=]/i.test(value)) return true;
  return findCommandPermission(channel, value) !== undefined;
};

const splitTrailingCommandOptions = (channel: ChannelContext, value: string): { response: string; options: string[] } => {
  let response = value.trim();
  const options: string[] = [];
  while (true) {
    const separatorIndex = response.lastIndexOf('/');
    if (separatorIndex < 0) break;
    const option = response.slice(separatorIndex + 1).trim();
    if (!isCommandOption(channel, option)) break;
    options.unshift(option);
    response = response.slice(0, separatorIndex).trim();
  }
  return { response, options };
};

const parseAddCommand = (channel: ChannelContext, value: string): {
  aliases: string[];
  definition: ChatCommandDefinition;
  description: string;
  allowedRoles: UserRole[];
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
    const { response, options } = splitTrailingCommandOptions(channel, prefix.slice(responseSeparatorIndex + 1));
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
  let permission: UserRole[] | undefined;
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
      permission = parseCommandPermission(channel, option);
      continue;
    }

    const bareRole = findCommandPermission(channel, option);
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

  const allowedRoles = permission || [UserRole.BASIC];
  if (/^url\s*=/i.test(responseText)) {
    if (argumentSeparator !== undefined || optionalArguments) {
      throw new ChatCommandError('In a command with a request, separator and optional go inside url=(...).');
    }
    try {
      return {
        aliases,
        definition: parseChatCommandRequestDirective(responseText),
        description,
        allowedRoles,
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
  return { aliases, definition, description, allowedRoles, isSubcommand };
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
  return { ...trigger, action, description };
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
  return { name, minutes, action, description };
};

const LIST_EXPIRATION_OFF = 'off';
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
      action,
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
  const targetMatch = stripCommandPrefix(sections[0].trim()).match(DEFAULT_VALUE_TARGET);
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
  const targetMatch = stripCommandPrefix(sections[0].trim()).match(DEFAULT_VALUE_TARGET);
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
  if (!new RegExp(`^!?${CHAT_NAME_SOURCE}$`, 'i').test(alias)) {
    throw new ChatCommandError('Give a valid command alias.');
  }
  const description = sanitizeChatMessageText(sections.slice(1).join(' / '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!description) throw new ChatCommandError('The description cannot be empty.');
  return { alias, description };
};

const addCommand: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const {
      aliases,
      definition,
      description,
      allowedRoles,
      isSubcommand,
    } = parseAddCommand(channel, value || '');
    const command = await channel.services.commands.addCommand(
      channel.id,
      aliases,
      definition,
      description,
      allowedRoles,
      isSubcommand,
    );
    chat.say(channel.name, `Command added: ${command.aliases.map((alias) => `!${alias}`).join(' ')}`);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(channel.name, error.message);
      return;
    }

    logger.error('Failed to add chat command:', error);
    chat.say(channel.name, 'Could not save the command because of an internal error.');
  }
};

const removeCommand: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  const aliases = (value || '').trim().split(/\s+/).filter(Boolean);
  if (aliases.length !== 1) {
    chat.say(channel.name, getCommandHelp(ADMIN_COMMANDS.REMOVE_COMMAND, channel));
    return;
  }

  try {
    const removed = await channel.services.commands.removeCommand(
      channel.id,
      aliases[0],
    );
    if (!removed) {
      chat.say(channel.name, `Alias ${aliases[0]} not found.`);
      return;
    }

    const displayedAlias = `!${removed.alias}`;
    const result = removed.valueDeleted
      ? `Alias removed: ${displayedAlias}. Its response was removed too because it had no other aliases.`
      : `Alias removed: ${displayedAlias}. Its response stays because it still has other aliases.`;
    chat.say(channel.name, result);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(channel.name, error.message);
      return;
    }

    logger.error('Failed to remove chat command alias:', error);
    chat.say(channel.name, 'Could not remove the alias because of an internal error.');
  }
};

const addCommandDescription: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const { alias, description } = parseCommandDescription(value || '');
    const command = await channel.services.commands.updateDescription(
      channel.id,
      alias,
      description,
    );
    chat.say(
      channel.name,
      `Description updated for ${command.aliases.map((commandAlias) => `!${commandAlias}`).join(', ')}.`,
    );
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(channel.name, error.message);
      return;
    }

    logger.error('Failed to update chat command description:', error);
    chat.say(channel.name, 'Could not update the description because of an internal error.');
  }
};

const addCommandDefaultValue: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const input = parseDefaultValueParts(value || '');
    await channel.services.commands.addDefaultValue(channel.id, input);
    chat.say(channel.name, `Default value added for !${input.alias} (${input.lookupValue}).`);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(channel.name, error.message);
      return;
    }
    logger.error('Failed to add chat command default value:', error);
    chat.say(channel.name, 'Could not save the default value because of an internal error.');
  }
};

const removeDefaultValue: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const { alias, targetField, lookupValue } = parseDefaultValueRemoval(value || '');
    const removedCount = await channel.services.commands.removeDefaultValues(
      channel.id,
      alias,
      targetField,
      lookupValue,
    );
    if (removedCount === 0) {
      chat.say(channel.name, `No default values found for !${alias}.`);
      return;
    }
    chat.say(channel.name, `Removed ${removedCount} default value(s) from !${alias}.`);
  } catch (error) {
    if (error instanceof ChatCommandError) {
      chat.say(channel.name, error.message);
      return;
    }
    logger.error('Failed to remove chat command default value:', error);
    chat.say(channel.name, 'Could not remove the default value because of an internal error.');
  }
};

const addEvent: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const event = parseAddEvent(value || '');
    const savedEvent = await channel.services.events.addEvent(
      channel.id,
      event.sourceType,
      event.eventKey,
      event.action,
      event.description,
    );
    chat.say(channel.name, `Event added: ${savedEvent.eventKey}.`);
  } catch (error) {
    if (error instanceof ChatCommandError || error instanceof ChatEventError) {
      chat.say(channel.name, error.message);
      return;
    }

    logger.error('Failed to add chat event:', error);
    chat.say(channel.name, 'Could not save the event because of an internal error.');
  }
};

const removeEvent: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const eventKey = sanitizeChatMessageText(value || '').trim();
    if (!eventKey) throw new ChatEventError('Give the event to remove.');
    const { sourceType, eventKey: normalizedKey } = getChatEventSourceType(eventKey);
    const removedKey = await channel.services.events.removeEvent(channel.id, sourceType, normalizedKey);
    chat.say(channel.name, `Event removed: ${removedKey}.`);
  } catch (error) {
    if (error instanceof ChatEventError) {
      chat.say(channel.name, error.message);
      return;
    }
    logger.error('Failed to remove chat event:', error);
    chat.say(channel.name, 'Could not remove the event because of an internal error.');
  }
};

const addTimer: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const timer = parseAddTimer(value || '');
    const savedTimer = await channel.services.timers.addTimer(
      channel.id,
      timer.name,
      timer.minutes,
      timer.action,
      timer.description,
    );
    await channel.timers.reload();
    chat.say(channel.name, `Timer added: ${savedTimer.name}, every ${savedTimer.intervalMinutes} min.`);
  } catch (error) {
    if (error instanceof ChatCommandError || error instanceof ChatTimerError) {
      chat.say(channel.name, error.message);
      return;
    }
    logger.error('Failed to add chat timer:', error);
    chat.say(channel.name, 'Could not save the timer because of an internal error.');
  }
};

const removeTimer: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const name = (value || '').trim();
    if (!name) throw new ChatTimerError('Give the timer to remove.');
    const removedName = await channel.services.timers.removeTimer(channel.id, name);
    await channel.timers.reload();
    chat.say(channel.name, `Timer removed: ${removedName}.`);
  } catch (error) {
    if (error instanceof ChatTimerError) {
      chat.say(channel.name, error.message);
      return;
    }
    logger.error('Failed to remove chat timer:', error);
    chat.say(channel.name, 'Could not remove the timer because of an internal error.');
  }
};

const addList: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const { name, initialItem, expiration } = parseAddList(value || '');
    const saved = await channel.services.lists.saveList(channel.id, name, { initialItem, expiration });
    chat.say(channel.name, String(saved));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(channel.name, 'false'); return; }
    logger.error('Failed to create chat list:', error);
    chat.say(channel.name, 'false');
  }
};

const removeList: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const name = (value || '').trim();
    if (!name) throw new ChatCommandError('Give the list name.');
    const removed = await channel.services.lists.removeList(channel.id, name);
    chat.say(channel.name, String(removed));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(channel.name, 'false'); return; }
    logger.error('Failed to remove chat list:', error);
    chat.say(channel.name, 'false');
  }
};

const addListItem: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const sections = splitTopLevelCommandSections(value || '');
    if (sections.length !== 2 || !sections[0]) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.ADD_LIST_ITEM));
    let item: unknown;
    try { item = JSON.parse(sections[1]); } catch { throw new ChatCommandError('The item must be a valid JSON object.'); }
    const inserted = await channel.services.lists.addItem(channel.id, sections[0], item);
    chat.say(channel.name, String(inserted !== false));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(channel.name, 'false'); return; }
    logger.error('Failed to add chat list item:', error);
    chat.say(channel.name, 'false');
  }
};

const updateListItem: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const sections = splitTopLevelCommandSections(value || '');
    if (sections.length !== 3 || !sections[0] || !sections[1]) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.UPDATE_LIST_ITEM));
    let changes: unknown;
    try { changes = JSON.parse(sections[2]); } catch { throw new ChatCommandError('The changes must be a valid JSON object.'); }
    const updated = await channel.services.lists.updateItem(channel.id, sections[0], sections[1], changes);
    chat.say(channel.name, String(updated));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(channel.name, 'false'); return; }
    logger.error('Failed to update chat list item:', error);
    chat.say(channel.name, 'false');
  }
};

const removeListItem: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const sections = splitTopLevelCommandSections(value || '');
    if (sections.length !== 2 || !sections[0] || !sections[1]) throw new ChatCommandError(getUsageMessage(ADMIN_COMMANDS.REMOVE_LIST_ITEM));
    const removed = await channel.services.lists.removeItem(channel.id, sections[0], sections[1]);
    chat.say(channel.name, String(removed));
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(channel.name, 'false'); return; }
    logger.error('Failed to remove chat list item:', error);
    chat.say(channel.name, 'false');
  }
};

const cleanList: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  try {
    const name = (value || '').trim();
    if (!name) throw new ChatCommandError('Give the list name.');
    await channel.services.lists.cleanList(channel.id, name);
    chat.say(channel.name, 'true');
  } catch (error) {
    if (error instanceof ChatCommandError) { chat.say(channel.name, 'false'); return; }
    logger.error('Failed to clean chat list:', error);
    chat.say(channel.name, 'false');
  }
};

const turnListOn: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  const name = (value || '').trim();
  if (!name) { chat.say(channel.name, 'false'); return; }
  try {
    chat.say(channel.name, String(await channel.services.lists.setAvailability(channel.id, name, true)));
  } catch (error) {
    logger.error('Failed to activate chat list:', error);
    chat.say(channel.name, 'false');
  }
};

const turnListOff: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  const name = (value || '').trim();
  if (!name) { chat.say(channel.name, 'false'); return; }
  try {
    chat.say(channel.name, String(await channel.services.lists.setAvailability(channel.id, name, false)));
  } catch (error) {
    logger.error('Failed to deactivate chat list:', error);
    chat.say(channel.name, 'false');
  }
};

const allowModsAdminCommands: BuiltinCommandHandler = async ({ chat, channel, value }) => {
  const channelId = channel.id;
  const option = (value || '').trim().toLowerCase();
  if (option !== 'on' && option !== 'off') {
    const state = channel.services.channelSettings.getSettings(channelId).allowModAdminCommands ? 'on' : 'off';
    chat.say(channel.name, `Moderators ${state === 'on' ? 'can' : 'cannot'} use the admin commands (${state}). Use ${ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS} on|off to change it.`);
    return;
  }
  try {
    await channel.services.channelSettings.setAllowModAdminCommands(channelId, option === 'on');
    chat.say(channel.name, option === 'on'
      ? 'Done: moderators can now use the admin commands.'
      : 'Done: the admin commands are for the broadcaster only again.');
  } catch (error) {
    logger.error('Failed to change admin command permissions:', error);
    chat.say(channel.name, 'Could not save the change because of an internal error.');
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
