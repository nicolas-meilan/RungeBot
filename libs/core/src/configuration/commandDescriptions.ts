import {
  ADMIN_COMMANDS,
  BuiltinCommand,
  getBuiltinCommands,
  INFO_COMMANDS,
  isBuiltinCommand,
} from './builtinCommands';
import {
  ChatCommand,
} from '../domain/commands';
import { allowedRolesFromRequiredRole, describeAllowedRoles } from '../actions/userRoles';
import { ChannelContext } from '../domain/channel';
import {
  getChatCommandArgumentNames,
  getChatCommandInputArgumentNames,
  getChatCommandPositionalArgumentNames,
} from '../services/chatCommandExecutor';
import { CHAT_COMMAND_DATA_KEY } from './chatCommandVariables';
import { INTERNAL_COMMAND_PREFIX, stripCommandPrefix } from './commandPrefix';

export type CommandDescription = {
  description: string;
  usage: string;
};

const NO_ARGUMENTS_USAGE = 'no arguments';

const noArguments = (description: string): CommandDescription => ({
  description,
  usage: NO_ARGUMENTS_USAGE,
});

const withArguments = (description: string, usage: string): CommandDescription => ({ description, usage });

// Built-in commands implemented in code. Commands stored in the database use their own description.
export const COMMAND_DESCRIPTIONS: Record<BuiltinCommand, CommandDescription> = {
  [INFO_COMMANDS.HELP]: withArguments('show the description, usage, and permission of a specific command', `${INFO_COMMANDS.HELP} !command`),
  [INFO_COMMANDS.COMMANDS]: noArguments('show the commands available to every user'),
  [INFO_COMMANDS.MOD_COMMANDS]: noArguments('show the commands available to moderators'),
  [INFO_COMMANDS.VIP_COMMANDS]: noArguments('show the commands available to VIPs'),
  [INFO_COMMANDS.HIDDEN_COMMANDS]: noArguments('show the hidden commands that other commands, events, and timers call'),
  [INFO_COMMANDS.ADMIN_COMMANDS]: noArguments(`show the built-in commands that manage the bot, such as ${ADMIN_COMMANDS.ADD_COMMAND} or ${ADMIN_COMMANDS.CLEAN_LIST}`),
  [ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS]: withArguments(
    'let moderators use the admin commands (on) or keep them for the broadcaster only (off); without an option, show the current state. Only the broadcaster can change it',
    `${ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS} [on|off]`,
  ),
  [ADMIN_COMMANDS.ADD_COMMAND]: withArguments(
    'add a command, optionally with a request that runs before its response. Separate sections with / and array values with commas; set the permission and subcommand flag before the final description, which is optional and can also be added later with !addcommanddescription',
    `${ADMIN_COMMANDS.ADD_COMMAND} !command,!alias / response or url=(https://api.example.com PATCH body={field=value} response="Done") [/ MOD or role=sub,vip] [/ subcommand] [/ description]`,
  ),
  [ADMIN_COMMANDS.ADD_EVENT]: withArguments(
    'attach a text, endpoint, or existing command action to a Twitch event or Power Up; the event name is stored in lowercase',
    `${ADMIN_COMMANDS.ADD_EVENT} event / action [/ description]`,
  ),
  [ADMIN_COMMANDS.REMOVE_EVENT]: withArguments('remove the action configured for a Twitch event or Power Up', `${ADMIN_COMMANDS.REMOVE_EVENT} event`),
  [ADMIN_COMMANDS.ADD_TIMER]: withArguments(
    'create or replace a recurring action that runs every given number of minutes while the stream is online; the action can be template text or {command=(!alias)}',
    `${ADMIN_COMMANDS.ADD_TIMER} name / minutes / action [/ description]`,
  ),
  [ADMIN_COMMANDS.REMOVE_TIMER]: withArguments('remove a recurring timer', `${ADMIN_COMMANDS.REMOVE_TIMER} name`),
  [ADMIN_COMMANDS.ADD_COMMAND_DESCRIPTION]: withArguments(
    'add or change the description of an existing command; the description keeps its letter case',
    `${ADMIN_COMMANDS.ADD_COMMAND_DESCRIPTION} !command / description`,
  ),
  [ADMIN_COMMANDS.REMOVE_COMMAND]: withArguments(
    'remove a command alias; if it was the last alias, the command and its default values are removed too',
    `${ADMIN_COMMANDS.REMOVE_COMMAND} !alias`,
  ),
  [ADMIN_COMMANDS.ADD_COMMAND_DEFAULT_VALUE]: withArguments(
    'store default values for a lookup key, or arguments to use when none are sent; VOID_ARGUMENTS takes one value per required argument, in order',
    `${ADMIN_COMMANDS.ADD_COMMAND_DEFAULT_VALUE} !command[.field] / key / value [/ value ...] | !command / VOID_ARGUMENTS / argument1 / argument2`,
  ),
  [ADMIN_COMMANDS.REMOVE_DEFAULT_VALUE]: withArguments(
    'remove the default values of a command, of one field, or of one lookup key',
    `${ADMIN_COMMANDS.REMOVE_DEFAULT_VALUE} !command[.field] [/ key]`,
  ),
  [ADMIN_COMMANDS.ADD_LIST]: withArguments(
    'create a channel list, or change an existing one: optionally add a JSON item, and set how long items last (m, h, or d; off removes it) and the action run for each expired item, with {ITEM...}; what is not sent stays as it was. Spaces in the name are stored as underscores',
    `${ADMIN_COMMANDS.ADD_LIST} list name [/ {"key":"...","value":"..."}] [/ 14d [/ action]]`,
  ),
  [ADMIN_COMMANDS.REMOVE_LIST]: withArguments('remove a channel list and all of its items', `${ADMIN_COMMANDS.REMOVE_LIST} list_name`),
  [ADMIN_COMMANDS.ADD_LIST_ITEM]: withArguments(
    'add an item to an existing list: a text is both its key and its value, or a JSON object (from { to }) with a key, a value, and any other fields; duplicate keys are rejected only when the list denies them',
    `${ADMIN_COMMANDS.ADD_LIST_ITEM} list_name / text | list_name / {"key":"id","value":"text","optional field":"data"}`,
  ),
  [ADMIN_COMMANDS.REMOVE_LIST_ITEM]: withArguments('remove the list item whose key matches', `${ADMIN_COMMANDS.REMOVE_LIST_ITEM} list_name / key`),
  [ADMIN_COMMANDS.UPDATE_LIST_ITEM]: withArguments(
    'change the list item whose key matches: a text becomes its value, a JSON object (from { to }) is merged into it; never changes its key, and works even when the list is off',
    `${ADMIN_COMMANDS.UPDATE_LIST_ITEM} list_name / key / new value | list_name / key / {"field":"new value"}`,
  ),
  [ADMIN_COMMANDS.CLEAN_LIST]: withArguments('remove every item of a list without deleting the list', `${ADMIN_COMMANDS.CLEAN_LIST} list_name`),
  [ADMIN_COMMANDS.LIST_ON]: withArguments('turn a list on so it accepts new items', `${ADMIN_COMMANDS.LIST_ON} list_name`),
  [ADMIN_COMMANDS.LIST_OFF]: withArguments('turn a list off so it stops accepting new items', `${ADMIN_COMMANDS.LIST_OFF} list_name`),
};

const addCommands = (commands: Map<string, string>, values: string[], permission: string) => {
  for (const command of values) {
    if (!commands.has(command)) commands.set(command, permission);
  }
};

/** Every command of a broadcaster's channel, stored and built-in, with the description of its permission. */
export const getCommandDefinitions = (channel: ChannelContext) => {
  const channelId = channel.id;
  const commands = new Map<string, string>();
  for (const command of channel.repos.chatCommands.getChatCommands(channelId)) {
    addCommands(commands, command.aliases.map((alias) => `!${alias}`), describeAllowedRoles(channel, command.allowedRoles));
  }
  for (const command of getBuiltinCommands()) {
    const role = channel.repos.channelSettings.getBuiltinCommandRequiredRole(channelId, command);
    if (!role) throw new Error(`Built-in command "${command}" has no configured permission role.`);
    addCommands(commands, [command], describeAllowedRoles(channel, allowedRolesFromRequiredRole(role)));
  }
  return commands;
};

/**
 * Arguments of a stored command in the order the chat fills them, joined by its separator: required
 * ones as <name> and optional ones as [/ <name>], such as <game> [/ <title>] [/ <tags>].
 */
const formatArgumentsUsage = (required: string[], optional: string[], separator = '/'): string => {
  const joiner = separator === ' ' ? ' ' : separator === '/' ? ' / ' : separator;
  const optionalJoiner = separator === '/' ? '/ ' : separator === ' ' ? '' : separator;
  const requiredUsage = required.map((name) => `<${name}>`).join(joiner);
  const optionalUsage = optional.map((name, index) => (
    `[${index === 0 && !requiredUsage ? '' : optionalJoiner}<${name}>]`
  ));
  return [requiredUsage, ...optionalUsage].filter(Boolean).join(separator === '/' || separator === ' ' ? ' ' : '');
};

const getStoredCommandArguments = ({ definition }: ChatCommand): string => {
  if (getChatCommandArgumentNames(definition).length > 0) {
    const required = getChatCommandPositionalArgumentNames(definition);
    return formatArgumentsUsage(
      required,
      getChatCommandInputArgumentNames(definition).slice(required.length),
      definition.argumentSeparator,
    );
  }

  const source = definition.response;
  const dataField = new RegExp(`\\{${CHAT_COMMAND_DATA_KEY}\\.([A-Za-z0-9_]+)`).exec(source)?.[1];
  if (dataField || new RegExp(`\\{${CHAT_COMMAND_DATA_KEY}\\}`).test(source)) {
    return `{"${dataField || 'field'}":"..."}`;
  }
  return /\{VALUE\}/i.test(source) ? '[text]' : '';
};

export const getCommandDescription = (
  command: string,
  channel: ChannelContext,
): CommandDescription => {
  const channelId = channel.id;
  const chatCommand = channel.repos.chatCommands.getChatCommand(channelId, command);
  if (chatCommand) {
    const commandArguments = getStoredCommandArguments(chatCommand);
    return {
      description: chatCommand.description || 'no description set',
      usage: commandArguments ? `${command} ${commandArguments}` : NO_ARGUMENTS_USAGE,
    };
  }

  return (isBuiltinCommand(command) && COMMAND_DESCRIPTIONS[command]) || noArguments('built-in command');
};

export const getUsageMessage = (command: BuiltinCommand): string => `Usage: ${COMMAND_DESCRIPTIONS[command].usage}`;

export const getCommandHelp = (command: string, channel: ChannelContext) => {
  const requestedCommand = command.trim() || INFO_COMMANDS.HELP;
  // The command can come with any prefix symbol or none: ?game, !game, and game are the same.
  const normalizedCommand = `${INTERNAL_COMMAND_PREFIX}${stripCommandPrefix(requestedCommand.toLowerCase())}`;
  const permission = getCommandDefinitions(channel).get(normalizedCommand);
  if (!permission) return `Unknown command ${normalizedCommand}. Use ${INFO_COMMANDS.HELP} !command to check a command.`;

  const { description, usage } = getCommandDescription(normalizedCommand, channel);
  return `${normalizedCommand}: ${description}; usage: ${usage}; permission: ${permission}.`;
};
