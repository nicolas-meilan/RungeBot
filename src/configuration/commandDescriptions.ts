import { BASE_STREAM_START_TIME_MIN } from './botEvents';
import {
  ADMIN_COMMANDS_KEY,
  ADD_COMMAND_KEY,
  ADD_EVENT_KEY,
  REMOVE_EVENT_KEY,
  ADD_TIMER_KEY,
  REMOVE_TIMER_KEY,
  ADD_COMMAND_DESCRIPTION_KEY,
  ADD_COMMAND_DEFAULT_VALUE_KEY,
  REMOVE_COMMAND_KEY,
  REMOVE_DEFAULT_VALUE_KEY,
  ADD_LIST_KEY,
  REMOVE_LIST_KEY,
  ADD_LIST_ITEM_KEY,
  REMOVE_LIST_ITEM_KEY,
  UPDATE_LIST_ITEM_KEY,
  CLEAN_LIST_KEY,
  LIST_ON_KEY,
  LIST_OFF_KEY,
  ALLOW_MODS_ADMIN_COMMANDS_KEY,
  BUILTIN_COMMANDS,
  COMMANDS_KEY,
  HELP_COMMAND,
  MOD_COMMANDS_KEY,
  START_STREAM_KEY,
  SUBCOMMANDS_KEY,
  VIP_COMMANDS_KEY,
  VIP_KEY,
} from './chat';
import {
  ChatCommand,
  getChatCommand,
  getChatCommands,
  getConfiguredChatCommandOwnerTwitchId,
} from '../db/chatCommands';
import { UserRole } from '../actions/userRoles';
import { getCommandPermissionDescription } from '../db/commandPermissions';
import { getBuiltinCommandRequiredRole } from '../db/channelSettings';
import {
  getChatCommandArgumentNames,
  getChatCommandPositionalArgumentNames,
} from '../services/chatCommandExecutor';
import { CHAT_COMMAND_DATA_KEY } from './chatCommandVariables';

export type CommandDescription = {
  description: string;
  usage: string;
};

const NO_ARGUMENTS_USAGE = 'sin atributos';

const noArguments = (description: string): CommandDescription => ({
  description,
  usage: NO_ARGUMENTS_USAGE,
});

const withArguments = (description: string, usage: string): CommandDescription => ({ description, usage });

// Built-in commands implemented in code. Commands stored in the database use their own description.
export const COMMAND_DESCRIPTIONS: Record<string, CommandDescription> = {
  [HELP_COMMAND]: withArguments('show the description, usage, and permission of a specific command', `${HELP_COMMAND} !command`),
  [COMMANDS_KEY]: noArguments('show the commands available to every user'),
  [MOD_COMMANDS_KEY]: noArguments('show the commands available to moderators'),
  [VIP_COMMANDS_KEY]: noArguments('show the commands available to VIPs'),
  [SUBCOMMANDS_KEY]: noArguments('show the internal subcommands that other commands, events, and timers call'),
  [ADMIN_COMMANDS_KEY]: noArguments('show the built-in commands that manage the bot, such as !addcommand or !cleanlist'),
  [ALLOW_MODS_ADMIN_COMMANDS_KEY]: withArguments(
    'let moderators use the admin commands (on) or keep them for the broadcaster only (off); without an option, show the current state. Only the broadcaster can change it',
    `${ALLOW_MODS_ADMIN_COMMANDS_KEY} [on|off]`,
  ),
  [ADD_COMMAND_KEY]: withArguments(
    'add a command, optionally with a request that runs before its response. Separate sections with / and array values with commas; set the permission and subcommand flag before the final description, which is optional and can also be added later with !addcommanddescription',
    `${ADD_COMMAND_KEY} !command,!alias / response or url=(https://api.example.com PATCH body={field=value} response="Done") [/ MOD] [/ subcommand] [/ description]`,
  ),
  [ADD_EVENT_KEY]: withArguments(
    'attach a text, endpoint, or existing command action to a Twitch event or Power Up; the event name is stored in lowercase',
    `${ADD_EVENT_KEY} event / action [/ description]`,
  ),
  [REMOVE_EVENT_KEY]: withArguments('remove the action configured for a Twitch event or Power Up', `${REMOVE_EVENT_KEY} event`),
  [ADD_TIMER_KEY]: withArguments(
    'create or replace a recurring action that runs every given number of minutes while the stream is online; the action can be template text or {command=(!alias)}',
    `${ADD_TIMER_KEY} name / minutes / action [/ description]`,
  ),
  [REMOVE_TIMER_KEY]: withArguments('remove a recurring timer', `${REMOVE_TIMER_KEY} name`),
  [ADD_COMMAND_DESCRIPTION_KEY]: withArguments(
    'add or change the description of an existing command; the description keeps its letter case',
    `${ADD_COMMAND_DESCRIPTION_KEY} !command / description`,
  ),
  [REMOVE_COMMAND_KEY]: withArguments(
    'remove a command alias; if it was the last alias, the command and its default values are removed too',
    `${REMOVE_COMMAND_KEY} !alias`,
  ),
  [ADD_COMMAND_DEFAULT_VALUE_KEY]: withArguments(
    'store default values for a lookup key, or arguments to use when none are sent; VOID_ARGUMENTS takes one value per required argument, in order',
    `${ADD_COMMAND_DEFAULT_VALUE_KEY} !command[.field] / key / value [/ value ...] | !command / VOID_ARGUMENTS / argument1 / argument2`,
  ),
  [REMOVE_DEFAULT_VALUE_KEY]: withArguments(
    'remove the default values of a command, of one field, or of one lookup key',
    `${REMOVE_DEFAULT_VALUE_KEY} !command[.field] [/ key]`,
  ),
  [ADD_LIST_KEY]: withArguments(
    'create a channel list and optionally add its first JSON item; spaces in the name are stored as underscores',
    `${ADD_LIST_KEY} list name [/ {"key":"...","value":"..."}]`,
  ),
  [REMOVE_LIST_KEY]: withArguments('remove a channel list and all of its items', `${REMOVE_LIST_KEY} list_name`),
  [ADD_LIST_ITEM_KEY]: withArguments(
    'add a JSON item to an existing list; every item needs a key and a value, and the key must be unique in the list',
    `${ADD_LIST_ITEM_KEY} list_name / {"key":"id","value":"text","optional field":"data"}`,
  ),
  [REMOVE_LIST_ITEM_KEY]: withArguments('remove the list item whose key matches', `${REMOVE_LIST_ITEM_KEY} list_name / key`),
  [UPDATE_LIST_ITEM_KEY]: withArguments(
    'change fields of the list item whose key matches; merges the given JSON into the item, never changes its key, and works even when the list is off',
    `${UPDATE_LIST_ITEM_KEY} list_name / key / {"field":"new value"}`,
  ),
  [CLEAN_LIST_KEY]: withArguments('remove every item of a list without deleting the list', `${CLEAN_LIST_KEY} list_name`),
  [LIST_ON_KEY]: withArguments('turn a list on so it accepts new items', `${LIST_ON_KEY} list_name`),
  [LIST_OFF_KEY]: withArguments('turn a list off so it stops accepting new items', `${LIST_OFF_KEY} list_name`),
  [START_STREAM_KEY]: withArguments(
    `announce the stream start with a ${BASE_STREAM_START_TIME_MIN}-minute countdown; accepts an optional number of minutes`,
    `${START_STREAM_KEY} [minutes]`,
  ),
  [VIP_KEY]: withArguments('give VIP to a specific user for two weeks', `${VIP_KEY} username`),
};

const addCommands = (commands: Map<string, string>, values: string[], permission: string) => {
  for (const command of values) {
    if (!commands.has(command)) commands.set(command, permission);
  }
};

const getRoleDescription = (role: UserRole): string => getCommandPermissionDescription(role);

export const getCommandDefinitions = (userId = getConfiguredChatCommandOwnerTwitchId()) => {
  const commands = new Map<string, string>();
  for (const command of getChatCommands(userId)) {
    addCommands(commands, command.aliases.map((alias) => `!${alias}`), getRoleDescription(command.requiredRole));
  }
  for (const command of BUILTIN_COMMANDS) {
    const role = getBuiltinCommandRequiredRole(userId, command);
    if (!role) throw new Error(`Built-in command "${command}" has no configured permission role.`);
    addCommands(commands, [command], getRoleDescription(role));
  }
  return commands;
};

const formatPositionalUsage = (names: string[], separator?: string) => (
  separator && names.length > 1
    ? names.map((name) => `<${name}>`).join(separator === ' ' ? ' ' : separator.trim() ? separator : ` ${separator} `)
    : names.slice(0, 1).map((name) => `<${name}>`).join('')
);

/**
 * Arguments of a stored command: positional ones as <name>, extra required ones as / name=...,
 * and optional ones as [/ name=...].
 */
const formatArgumentsUsage = (required: string[], optional: string[], separator?: string): string => [
  formatPositionalUsage(required, separator),
  ...(!separator ? required.slice(1) : []).map((name) => `/ ${name}=...`),
  ...optional.map((name) => `[/ ${name}=...]`),
].filter(Boolean).join(' ');

const getStoredCommandArguments = ({ definition }: ChatCommand): string => {
  if (getChatCommandArgumentNames(definition).length > 0) {
    return formatArgumentsUsage(
      getChatCommandPositionalArgumentNames(definition),
      definition.optionalArguments || [],
      definition.argumentSeparator,
    );
  }

  const source = definition.response;
  // An empty response is the built-in TTS behavior: the command reads the text it receives.
  if (!definition.request && !source.trim()) return '<texto>';
  const dataField = new RegExp(`\\{${CHAT_COMMAND_DATA_KEY}\\.([A-Za-z0-9_]+)`).exec(source)?.[1];
  if (dataField || new RegExp(`\\{${CHAT_COMMAND_DATA_KEY}\\}`).test(source)) {
    return `{"${dataField || 'campo'}":"..."}`;
  }
  return /\{VALUE\}/i.test(source) ? '[texto]' : '';
};

export const getCommandDescription = (
  command: string,
  userId = getConfiguredChatCommandOwnerTwitchId(),
): CommandDescription => {
  const chatCommand = getChatCommand(userId, command);
  if (chatCommand) {
    const commandArguments = getStoredCommandArguments(chatCommand);
    return {
      description: chatCommand.description || 'sin descripción configurada',
      usage: commandArguments ? `${command} ${commandArguments}` : NO_ARGUMENTS_USAGE,
    };
  }

  return COMMAND_DESCRIPTIONS[command] || noArguments('built-in command');
};

export const getCommandHelp = (command: string) => {
  const requestedCommand = command.trim() || HELP_COMMAND;
  const normalizedCommand = requestedCommand.toLowerCase().startsWith('!') ? requestedCommand.toLowerCase() : `!${requestedCommand.toLowerCase()}`;
  const userId = getConfiguredChatCommandOwnerTwitchId();
  const permission = getCommandDefinitions(userId).get(normalizedCommand);
  if (!permission) return `No conozco el comando ${normalizedCommand}. Usá ${HELP_COMMAND} para consultar un comando válido.`;

  const { description, usage } = getCommandDescription(normalizedCommand, userId);
  return `${normalizedCommand}: ${description}; uso: ${usage}; permiso: ${permission}.`;
};
