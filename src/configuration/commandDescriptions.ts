import { BASE_STREAM_START_TIME_MIN } from './botEvents';
import {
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
  BOT_MESSAGES_CONFIG,
  BROADCASTER_MESSAGES_CONFIG,
  COMMANDS_KEY,
  HELP_COMMAND,
  SHOW_COMMAND_SYNTAX_KEY,
  MOD_COMMANDS_KEY,
  MODS_ACTIONS_CONFIG,
  START_STREAM_KEY,
  USERS_ACTIONS_CONFIG,
  VIP_COMMANDS_KEY,
  VIP_KEY,
} from './chat';
import {
  getChatCommand,
  getChatCommands,
  getConfiguredChatCommandOwnerTwitchId,
} from '../db/chatCommands';
import { UserRole } from '../actions/userRoles';
import {
  getBuiltinCommandRole,
  getCommandPermissionDescription,
} from '../db/commandPermissions';
import {
  getChatCommandEndpointArgumentNames,
  getChatCommandEndpointPositionalArgumentNames,
  getChatCommandTextArgumentNames,
  getChatCommandTextPositionalArgumentNames,
  getChatCommandTextResponse,
  parseChatCommandEndpointValue,
  parseChatCommandTextValue,
} from '../services/chatCommandExecutor';
import { CHAT_COMMAND_DATA_KEY } from './chatCommandContext';

export type CommandDescription = {
  description: string;
  usage: string;
};

const noArguments = (description: string): CommandDescription => ({
  description,
  usage: 'sin atributos',
});

const withArguments = (description: string, usage: string): CommandDescription => ({ description, usage });

export const COMMAND_DESCRIPTIONS: Record<string, CommandDescription> = {    
  [HELP_COMMAND]: withArguments('mostrar la descripción y forma de uso de un comando específico', `${HELP_COMMAND} !comando`),    
  [SHOW_COMMAND_SYNTAX_KEY]: withArguments('desglosar los argumentos y datos que recibe un comando', `${SHOW_COMMAND_SYNTAX_KEY} !comando`),
  [COMMANDS_KEY]: noArguments('mostrar los comandos disponibles para todos los usuarios'),
  [MOD_COMMANDS_KEY]: noArguments('mostrar los comandos disponibles para moderadores'),
  [VIP_COMMANDS_KEY]: noArguments('mostrar los comandos disponibles para VIPs'),
  [ADD_COMMAND_KEY]: withArguments(
    'agregar un comando de texto o endpoint. Separá secciones con / y arrays con coma; configurá permiso y subcommand antes de la descripción final, que es opcional; también podés agregarla luego con !addcommanddescription',
    `${ADD_COMMAND_KEY} !comando,!alias / respuesta o url=(https://api.example.com PATCH body={campo=valor} response="Listo") / MOD / subcommand / descripción`,
  ),
  [ADD_EVENT_KEY]: withArguments(
    'asociar una acción de texto, endpoint o comando existente a un evento de Twitch o Power Up; el evento se normaliza en minúsculas',
    `${ADD_EVENT_KEY} onsub / {command=(!onsub {DATA})}`,
  ),
  [REMOVE_EVENT_KEY]: withArguments(
    'eliminar una acción configurada para un evento de Twitch o Power Up',
    `${REMOVE_EVENT_KEY} onsub`,
  ),
  [ADD_TIMER_KEY]: withArguments(
    'crear o reemplazar un mensaje automático que se ejecuta cada tantos minutos mientras el directo está online; la acción puede ser texto con plantillas o {command=(!alias)}',
    `${ADD_TIMER_KEY} follow / 25 / {command=(!mensajefollow)} [/ descripción]`,
  ),
  [REMOVE_TIMER_KEY]: withArguments('eliminar un mensaje automático', `${REMOVE_TIMER_KEY} follow`),
  [ADD_COMMAND_DESCRIPTION_KEY]: withArguments(
    'agregar o cambiar la descripción de un comando existente; la descripción conserva mayúsculas y minúsculas',
    `${ADD_COMMAND_DESCRIPTION_KEY} !comando / descripción`,
  ),
  [REMOVE_COMMAND_KEY]: withArguments(
    'eliminar un alias de comando; si era el último alias, también se eliminan el comando y sus valores predeterminados',
    `${REMOVE_COMMAND_KEY} !alias`,
  ),
  [ADD_COMMAND_DEFAULT_VALUE_KEY]: withArguments(
    'guardar valores predeterminados asociados a una clave de búsqueda o argumentos para cuando no se envía ninguno; VOID_ARGUMENTS recibe un valor por argumento obligatorio, en orden',
    `${ADD_COMMAND_DEFAULT_VALUE_KEY} !comando[.campo] / clave / valor [ / valor ... ] | !comando / VOID_ARGUMENTS / argumento1 / argumento2`,
  ),
  [REMOVE_DEFAULT_VALUE_KEY]: withArguments(
    'eliminar valores predeterminados de un comando, de un campo o de una clave de búsqueda',
    `${REMOVE_DEFAULT_VALUE_KEY} !comando[.campo] [/ clave]`,
  ),
  [ADD_LIST_KEY]: withArguments('crear una lista del perfil del canal y opcionalmente agregar su primer objeto JSON; los espacios del nombre se guardan como guiones bajos', `${ADD_LIST_KEY} nombre de lista [/ {"key":"...","value":"..."}]`),
  [REMOVE_LIST_KEY]: withArguments('eliminar una lista del perfil del canal y todos sus elementos', `${REMOVE_LIST_KEY} nombre_de_lista`),
  [ADD_LIST_ITEM_KEY]: withArguments('agregar un objeto JSON a una lista existente; cada objeto requiere key y value', `${ADD_LIST_ITEM_KEY} nombre_de_lista / {"key":"id","value":"texto","propiedad opcional":"dato"}`),
  [REMOVE_LIST_ITEM_KEY]: withArguments('eliminar de una lista el elemento cuya propiedad key coincide', `${REMOVE_LIST_ITEM_KEY} nombre_de_lista / key`),
  [UPDATE_LIST_ITEM_KEY]: withArguments('modificar campos del elemento cuya propiedad key coincide; combina el JSON indicado con el elemento existente, no cambia su key y funciona aunque la lista esté apagada', `${UPDATE_LIST_ITEM_KEY} nombre_de_lista / key / {"campo":"nuevo valor"}`),
  [CLEAN_LIST_KEY]: withArguments('vaciar los elementos de una lista sin eliminar la lista', `${CLEAN_LIST_KEY} nombre_de_lista`),
  [LIST_ON_KEY]: withArguments('activar una lista para que acepte nuevos elementos', `${LIST_ON_KEY} nombre_de_lista`),
  [LIST_OFF_KEY]: withArguments('apagar una lista para que no acepte nuevos elementos', `${LIST_OFF_KEY} nombre_de_lista`),
  [START_STREAM_KEY]: withArguments(`iniciar el directo con ${BASE_STREAM_START_TIME_MIN} minutos de demora. Acepta una cantidad de minutos opcional`, `${START_STREAM_KEY} [minutos]`),    
  [VIP_KEY]: withArguments('solicitar VIP para un usuario específico', `${VIP_KEY} usuario`),    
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
  const builtinCommands = [
    ...USERS_ACTIONS_CONFIG,
    ...MODS_ACTIONS_CONFIG,
    ...BOT_MESSAGES_CONFIG,
    ...BROADCASTER_MESSAGES_CONFIG,
  ];
  for (const command of builtinCommands) {
    const role = getBuiltinCommandRole(command);
    if (!role) throw new Error(`Built-in command "${command}" has no configured permission role.`);
    addCommands(commands, [command], getRoleDescription(role));
  }
  return commands;
};

const formatPositionalUsage = (names: string[], separator?: string) => (
  separator && names.length > 1
    ? names.map((name) => `<${name}>`).join(separator === ' ' ? ' ' : ` ${separator} `)
    : names.slice(0, 1).map((name) => `<${name}>`).join('')
);

const getTextArgumentsUsage = (value: string): string => {
  const definition = parseChatCommandTextValue(value);
  const required = getChatCommandTextPositionalArgumentNames(value);
  const optional = getChatCommandTextArgumentNames(value).filter((name) => !required.includes(name));
  return [
    formatPositionalUsage(required, definition?.argumentSeparator),
    ...(!definition?.argumentSeparator ? required.slice(1) : []).map((name) => `/ ${name}=...`),
    ...optional.map((name) => `/ ${name}=...`),
  ].filter(Boolean).join(' ');
};

export const getCommandDescription = (
  command: string,
  userId = getConfiguredChatCommandOwnerTwitchId(),
): CommandDescription => {
  const chatCommand = getChatCommand(userId, command);
  if (chatCommand && !chatCommand.isSubcommand) {
    const endpoint = parseChatCommandEndpointValue(chatCommand.value);
    const endpointArguments = endpoint
      ? [...getChatCommandEndpointArgumentNames(endpoint)]
        .map((name) => `${name}=...`).join(' / ')
      : getTextArgumentsUsage(chatCommand.value);
    const description = {
      description: chatCommand.description || 'sin descripción configurada',
      usage: [
        chatCommand.aliases.map((alias) => `!${alias}`).join(', '),
        endpointArguments,
      ].filter(Boolean).join(' '),
    };
    COMMAND_DESCRIPTIONS[command] = description;
    return description;
  }

  return COMMAND_DESCRIPTIONS[command] || noArguments('comando integrado');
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

export const getCommandSyntax = (rawCommand: string): string => {
  const requested = rawCommand.trim().split(/\s+/, 1)[0] || '';
  const alias = requested.startsWith('!') ? requested : `!${requested}`;
  const normalizedAlias = alias.toLowerCase();
  if (!/^![a-z0-9]+$/.test(normalizedAlias)) {
    return `Uso: ${SHOW_COMMAND_SYNTAX_KEY} !comando.`;
  }

  const command = getChatCommand(getConfiguredChatCommandOwnerTwitchId(), normalizedAlias);
  if (!command) return `No encontré el comando ${normalizedAlias}.`;

  const endpoint = parseChatCommandEndpointValue(command.value);
  if (endpoint) {
    const required = getChatCommandEndpointPositionalArgumentNames(endpoint);
    const optional = new Set((endpoint.optionalArguments || []).map((name) => name.toLowerCase()));
    const positionalUsage = endpoint.argumentSeparator && required.length > 1
      ? required.map((name) => `<${name}>`).join(endpoint.argumentSeparator)
      : required.slice(0, 1).map((name) => `<${name}>`).join('');
    const namedUsage = [
      ...(!endpoint.argumentSeparator ? required.slice(1) : []).map((name) => `${name}=...`),
      ...[...optional].map((name) => `${name}=...`),
    ];
    const usage = [
      positionalUsage,
      ...namedUsage.map((argument) => `/ ${argument}`),
    ].filter(Boolean).join(' ');
    const dataPaths = [...new Set(
      [...JSON.stringify({ body: endpoint.body, response: endpoint.response })
        .matchAll(new RegExp(`\\{${CHAT_COMMAND_DATA_KEY}\\.([A-Za-z0-9_.]+)\\}`, 'g'))]
        .map((match) => match[1]),
    )];
    const dataUsage = dataPaths.length
      ? ` JSON en {${CHAT_COMMAND_DATA_KEY}}: ${dataPaths.join(', ')}.`
      : '';
    return `${command.aliases.map((name) => `!${name}`).join(', ')} ${usage || 'sin argumentos'}.${dataUsage}`;
  }

  const textArguments = getTextArgumentsUsage(command.value);
  if (textArguments) {
    return `${command.aliases.map((name) => `!${name}`).join(', ')} ${textArguments}.`;
  }

  const source = getChatCommandTextResponse(command.value);
  const acceptsText = /\{VALUE\}/i.test(source);
  const dataPaths = [...new Set(
    [...source.matchAll(new RegExp(`\\{${CHAT_COMMAND_DATA_KEY}\\.([A-Za-z0-9_.]+)\\}`, 'g'))]
      .map((match) => match[1]),
  )];
  const acceptsData = new RegExp(`\\{${CHAT_COMMAND_DATA_KEY}(?:\\.|\\})`).test(source);
  const syntax = command.aliases.map((name) => `!${name}`).join(', ');
  const usage = acceptsData
    ? `${syntax} {"${dataPaths[0] || 'campo'}":"..."}${acceptsText ? ` o ${syntax} [texto]` : ''}`
    : acceptsText ? `${syntax} [texto]` : `${syntax} sin argumentos`;
  const dataDetails = dataPaths.length ? ` Campos JSON usados: ${dataPaths.join(', ')}.` : '';
  return `${usage}.${dataDetails}`;
};
