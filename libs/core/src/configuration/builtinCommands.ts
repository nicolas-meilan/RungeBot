export const INFO_COMMANDS = {
  HELP: '!help',
  COMMANDS: '!commands',
  MOD_COMMANDS: '!modcommands',
  VIP_COMMANDS: '!vipcommands',
  HIDDEN_COMMANDS: '!hiddencommands',
  ADMIN_COMMANDS: '!admincommands',
} as const;

export const ADMIN_COMMANDS = {
  ADD_COMMAND: '!addcommand',
  REMOVE_COMMAND: '!removecommand',
  ADD_COMMAND_DESCRIPTION: '!addcommanddescription',
  ADD_COMMAND_DEFAULT_VALUE: '!addcommanddefaultvalue',
  REMOVE_DEFAULT_VALUE: '!removedefaultvalue',
  ADD_EVENT: '!addevent',
  REMOVE_EVENT: '!removeevent',
  ADD_TIMER: '!addtimer',
  REMOVE_TIMER: '!removetimer',
  ADD_LIST: '!addlist',
  REMOVE_LIST: '!removelist',
  ADD_LIST_ITEM: '!addlistitem',
  UPDATE_LIST_ITEM: '!updatelistitem',
  REMOVE_LIST_ITEM: '!removelistitem',
  CLEAN_LIST: '!cleanlist',
  LIST_ON: '!liston',
  LIST_OFF: '!listoff',
  ALLOW_MODS_ADMIN_COMMANDS: '!allowmodsadmincommands',
} as const;

/**
 * The built-ins that change lists. Each one is also a template function named like the command without
 * its !, with the same arguments separated by commas: {addlistitem=(queue, {USER.username})}.
 */
export const LIST_COMMANDS = [
  ADMIN_COMMANDS.ADD_LIST,
  ADMIN_COMMANDS.REMOVE_LIST,
  ADMIN_COMMANDS.ADD_LIST_ITEM,
  ADMIN_COMMANDS.UPDATE_LIST_ITEM,
  ADMIN_COMMANDS.REMOVE_LIST_ITEM,
  ADMIN_COMMANDS.CLEAN_LIST,
  ADMIN_COMMANDS.LIST_ON,
  ADMIN_COMMANDS.LIST_OFF,
] as const;
export type ListCommand = typeof LIST_COMMANDS[number];

export const isListCommand = (command: string): command is ListCommand => (
  (LIST_COMMANDS as readonly string[]).includes(command)
);

/** The template function names of the list built-ins: addlist, addlistitem, liston, ... */
export const LIST_FUNCTION_NAMES = LIST_COMMANDS.map((command) => command.slice(1));

export type InfoCommand = typeof INFO_COMMANDS[keyof typeof INFO_COMMANDS];
export type AdminCommand = typeof ADMIN_COMMANDS[keyof typeof ADMIN_COMMANDS];
export type BuiltinCommand = InfoCommand | AdminCommand;

export const getInfoCommands = (): InfoCommand[] => Object.values(INFO_COMMANDS);

export const getAdminCommands = (): AdminCommand[] => Object.values(ADMIN_COMMANDS);

export const getBuiltinCommands = (): BuiltinCommand[] => [...getInfoCommands(), ...getAdminCommands()];

export const isInfoCommand = (command: string): command is InfoCommand => (
  (getInfoCommands() as string[]).includes(command)
);

export const isAdminCommand = (command: string): command is AdminCommand => (
  (getAdminCommands() as string[]).includes(command)
);

export const isBuiltinCommand = (command: string): command is BuiltinCommand => (
  isInfoCommand(command) || isAdminCommand(command)
);

export const isChannelSettingsCommand = (command: string): boolean => (
  command === ADMIN_COMMANDS.ALLOW_MODS_ADMIN_COMMANDS
);

export const getModDelegableAdminCommands = (): AdminCommand[] => (
  getAdminCommands().filter((command) => !isChannelSettingsCommand(command))
);
