import { BASE_STREAM_START_TIME_MIN } from './botEvents';
import {
  ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY,
  ADD_COMMAND_KEY,
  ADD_EVENT_KEY,
  REMOVE_EVENT_KEY,
  ADD_COMMAND_DESCRIPTION_KEY,
  ADD_COMMAND_DEFAULT_VALUE_KEY,
  REMOVE_COMMAND_KEY,
  REMOVE_DEFAULT_VALUE_KEY,
  ADD_LIST_KEY,
  REMOVE_LIST_KEY,
  ADD_LIST_ITEM_KEY,
  REMOVE_LIST_ITEM_KEY,
  CLEAN_LIST_KEY,
  LIST_ON_KEY,
  LIST_OFF_KEY,
  ADD_TO_PLAYERS_QUEUE_KEY,
  ADD_TO_PLAYERS_QUEUE_KEY_ALIAS,
  AI_EXTERNAL_INFORMATION_OFF_KEY,
  AI_EXTERNAL_INFORMATION_ON_KEY,
  BOT_MESSAGES_CONFIG,
  BROADCASTER_MESSAGES_CONFIG,
  COMMANDS_KEY,
  DELETE_PLAYER_FROM_QUEUE_KEY,
  HELP_COMMAND,
  SHOW_COMMAND_SYNTAX_KEY,
  JOKE_ALIAS_KEY,
  JOKE_KEY,
  MOD_COMMANDS_KEY,
  PLAYERS_QUEUE_PRIORITY_BENEFITS,
  FRIDGE_KEY,
  LEAVE_PLAYERS_QUEUE_KEY,
  LOTTERY_CLEAN_COMMAND,
  LOTTERY_COMMAND,
  LOTTERY_LIST_COMMAND,
  LOTTERY_PAUSE_COMMAND,
  LOTTERY_REMOVE_COMMAND,
  LOTTERY_RESUME_COMMAND,
  LOTTERY_START_COMMAND,
  LOTTERY_STATUS_COMMAND,
  MODS_ACTIONS_CONFIG,
  MOVE_PLAYER_FROM_QUEUE_KEY,
  START_STREAM_KEY,
  FULL_TTS_ON_KEY,
  FULL_TTS_OFF_KEY,
  USERS_ACTIONS_CONFIG,
  VALORANT_ELO_KEY,
  VALORANT_ID_ALIAS_KEY,
  VALORANT_KEY,
  VALORANT_RANK_ALIAS_2_KEY,
  VALORANT_RANK_ALIAS_KEY,
  VALORANT_RANK_KEY,
  VALORANT_RANDOM_AGENT_KEY,
  VIP_ACTIONS_CONFIG,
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
  parseChatCommandEndpointValue,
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
  [VALORANT_RANK_KEY]: withArguments('mostrar únicamente el rango ACTUAL de Valorant; no ofrece historial, evolución, rango mínimo, rango máximo ni estadísticas acumuladas. Acepta un usuario#tag de LATAM; sin argumento usa el default configurado en la base de datos, si existe', `${VALORANT_RANK_KEY} [usuario#tag]`),
  [VALORANT_RANK_ALIAS_KEY]: withArguments('mostrar únicamente el rango ACTUAL de Valorant; no ofrece historial, evolución, rango mínimo, rango máximo ni estadísticas acumuladas. Acepta un usuario#tag de LATAM; sin argumento usa el default configurado en la base de datos, si existe', `${VALORANT_RANK_ALIAS_KEY} [usuario#tag]`),
  [VALORANT_ELO_KEY]: withArguments('mostrar únicamente el rango ACTUAL de Valorant; no ofrece historial, evolución, rango mínimo, rango máximo ni estadísticas acumuladas. Acepta un usuario#tag de LATAM; sin argumento usa el default configurado en la base de datos, si existe', `${VALORANT_ELO_KEY} [usuario#tag]`),
  [VALORANT_RANK_ALIAS_2_KEY]: withArguments('mostrar únicamente el rango ACTUAL de Valorant; no ofrece historial, evolución, rango mínimo, rango máximo ni estadísticas acumuladas. Acepta un usuario#tag de LATAM; sin argumento usa el default configurado en la base de datos, si existe', `${VALORANT_RANK_ALIAS_2_KEY} [usuario#tag]`),
  [VALORANT_KEY]: withArguments('mostrar únicamente el rango ACTUAL de Valorant; no ofrece historial, evolución, rango mínimo, rango máximo ni estadísticas acumuladas. Acepta un usuario#tag de LATAM; sin argumento usa el default configurado en la base de datos, si existe', `${VALORANT_KEY} [usuario#tag]`),
  [VALORANT_ID_ALIAS_KEY]: withArguments('mostrar únicamente el rango ACTUAL de Valorant; no ofrece historial, evolución, rango mínimo, rango máximo ni estadísticas acumuladas. Acepta un usuario#tag de LATAM; sin argumento usa el default configurado en la base de datos, si existe', `${VALORANT_ID_ALIAS_KEY} [usuario#tag]`),
  [FRIDGE_KEY]: withArguments('decir un chiste pasado de tono sobre una heladera y carne usando un username o nick', `${FRIDGE_KEY} usuario`),    
  [HELP_COMMAND]: withArguments('mostrar la descripción y forma de uso de un comando específico', `${HELP_COMMAND} !comando`),    
  [SHOW_COMMAND_SYNTAX_KEY]: withArguments('desglosar los argumentos y datos que recibe un comando', `${SHOW_COMMAND_SYNTAX_KEY} !comando`),
  [COMMANDS_KEY]: noArguments('mostrar los comandos disponibles para todos los usuarios'),
  [MOD_COMMANDS_KEY]: noArguments('mostrar los comandos disponibles para moderadores'),
  [VIP_COMMANDS_KEY]: noArguments('mostrar los comandos disponibles para VIPs'),
  [JOKE_KEY]: noArguments('mostrar un chiste'),
  [JOKE_ALIAS_KEY]: noArguments('mostrar un chiste'),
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
  [CLEAN_LIST_KEY]: withArguments('vaciar los elementos de una lista sin eliminar la lista', `${CLEAN_LIST_KEY} nombre_de_lista`),
  [LIST_ON_KEY]: withArguments('activar una lista para que acepte nuevos elementos', `${LIST_ON_KEY} nombre_de_lista`),
  [LIST_OFF_KEY]: withArguments('apagar una lista para que no acepte nuevos elementos', `${LIST_OFF_KEY} nombre_de_lista`),
  [ADD_TO_PLAYERS_QUEUE_KEY]: noArguments(`sumar al usuario que lo solicita a la lista para jugar. Beneficio de la lista: ${PLAYERS_QUEUE_PRIORITY_BENEFITS}`),    
  [ADD_TO_PLAYERS_QUEUE_KEY_ALIAS]: noArguments(`sumar al usuario que lo solicita a la lista para jugar. Beneficio de la lista: ${PLAYERS_QUEUE_PRIORITY_BENEFITS}`),    
  [LEAVE_PLAYERS_QUEUE_KEY]: noArguments('sacar al usuario que lo solicita de la lista para jugar'),    
  [LOTTERY_COMMAND]: noArguments('participar del sorteo'),    
  [LOTTERY_STATUS_COMMAND]: noArguments('consultar si el usuario participa del sorteo'),    
  [LOTTERY_LIST_COMMAND]: noArguments('mostrar la cantidad de participantes del sorteo'),    
  [FULL_TTS_ON_KEY]: noArguments('activar el modo TTS completo de la IA. Hace que todas las respuestas de la IA salgan por voz sin límite de caracteres'),    
  [FULL_TTS_OFF_KEY]: noArguments('desactivar el modo TTS completo de la IA'),    
  [AI_EXTERNAL_INFORMATION_ON_KEY]: noArguments('activar información externa / fuentes externas de la IA'),
  [AI_EXTERNAL_INFORMATION_OFF_KEY]: noArguments('desactivar información externa / fuentes externas de la IA'),
  [VALORANT_RANDOM_AGENT_KEY]: noArguments('elegir un agente aleatorio de Valorant'),    
  [MOVE_PLAYER_FROM_QUEUE_KEY]: withArguments('mover un usuario a otra posición dentro de la lista de jugadores', `${MOVE_PLAYER_FROM_QUEUE_KEY} usuario`),    
  [DELETE_PLAYER_FROM_QUEUE_KEY]: withArguments('quitar un usuario de la lista de jugadores', `${DELETE_PLAYER_FROM_QUEUE_KEY} usuario`),    
  [ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY]: withArguments('agregar manualmente un usuario a la lista de jugadores. Acepta un nombre con o sin @ y un indicador prioritario opcional', `${ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY} usuario [/ prioritario]`),
  [LOTTERY_START_COMMAND]: noArguments('iniciar el sorteo'),    
  [LOTTERY_CLEAN_COMMAND]: noArguments('limpiar todos los participantes del sorteo'),    
  [LOTTERY_REMOVE_COMMAND]: withArguments('quitar un usuario específico del sorteo', `${LOTTERY_REMOVE_COMMAND} usuario`),    
  [LOTTERY_PAUSE_COMMAND]: noArguments('pausar el sorteo actual'),    
  [LOTTERY_RESUME_COMMAND]: noArguments('reanudar el sorteo pausado'),    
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
    ...VIP_ACTIONS_CONFIG,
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
      : '';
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

  const source = command.value;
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
