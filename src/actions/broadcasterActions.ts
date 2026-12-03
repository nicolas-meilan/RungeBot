import { sendEventStartStream } from '../services/botEvents';
import {
  ADD_EVENT_KEY,
  REMOVE_EVENT_KEY,
  ADD_TIMER_KEY,
  REMOVE_TIMER_KEY,
  ADD_COMMAND_KEY,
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
  STREAM_START_ALERT_LONG,
  START_ACTION_ERROR,
  START_ACTION_SUCCESS,
  START_STREAM_KEY,
  STRING_PARAM,
  VIP_KEY,
  ALLOW_MODS_ADMIN_COMMANDS_KEY,
  BUILTIN_COMMANDS,
} from '../configuration/chat';
import { getChannelSettings, setAllowModAdminCommands } from '../db/channelSettings';
import { getChatEventSourceType } from '../configuration/chatEvents';
import logger from '../utils/logger';
import Stream from '../Stream';
import { BASE_STREAM_START_TIME_MIN } from '../configuration/botEvents';
import { delay } from '../utils/system';
import { ActionsType } from './type';
import { twoWeeksVipRequest } from './powerups';
import { getCommandHelp } from '../configuration/commandDescriptions';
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
import { addUniqueChatListItem, cleanChatList, createChatList, removeChatList, removeChatListItem, setChatListAvailability, updateChatListItem } from '../db/chatLists';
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

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

const parseCommandPermission = (value?: string): UserRole => {
  const permission = (value || 'BASIC')
    .trim()
    .replace(/^(?:permission|role)\s*[:=]\s*/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const role = parseCommandPermissionRole(permission);
  if (!role) {
    throw new ChatCommandError('Permiso inválido. Usá BASIC, SUBSCRIPTOR, VIP, MOD, BOT o BROADCASTER.');
  }
  return role;
};

const isCommandOption = (value: string): boolean => {
  if (!value.trim()) return false;
  if (/^subcommand(?:\s*[:=]\s*(?:true|false))?$/i.test(value)) return true;
  if (/^(?:permission|role)\s*[:=]/i.test(value)) return true;
  try {
    parseCommandPermission(value);
    return true;
  } catch {
    return false;
  }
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
    if (responseSeparatorIndex < 0) throw new ChatCommandError('Falta separar los alias y la respuesta con /.');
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
      throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de comando inválido.');
    }
  } else {
    let sections: string[];
    try {
      sections = splitTopLevelCommandSections(value);
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de comando inválido.');
    }
    if (sections.length < 2) {
      throw new ChatCommandError('Usá alias / respuesta o endpoint / opciones opcionales / descripción.');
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
      if (argumentSeparator !== undefined) throw new ChatCommandError('La opción separator está duplicada.');
      argumentSeparator = separatorMatch[2] ?? separatorMatch[3];
      continue;
    }

    const optionalMatch = option.match(/^optional\s*=\s*([a-z0-9_,\s]+)$/i);
    if (optionalMatch) {
      if (optionalArguments) throw new ChatCommandError('La opción optional está duplicada.');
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
      if (subcommandFlagWasSet) throw new ChatCommandError('La opción subcommand está duplicada.');
      subcommandFlagWasSet = true;
      isSubcommand = subcommandMatch[1]?.toLowerCase() !== 'false';
      continue;
    }

    if (/^(?:permission|role)\s*[:=]/i.test(option)) {
      if (permission) throw new ChatCommandError('El permiso de ejecución está duplicado.');
      permission = parseCommandPermission(option);
      continue;
    }

    try {
      const parsedPermission = parseCommandPermission(option);
      if (permission) throw new ChatCommandError('El permiso de ejecución está duplicado.');
      permission = parsedPermission;
    } catch (error) {
      if (error instanceof ChatCommandError && /duplicado/.test(error.message)) throw error;
      descriptionParts.push(option);
    }
  }

  const description = sanitizeChatMessageText(descriptionParts.join(' / '))
    .replace(/\s+/g, ' ')
    .trim();
  const aliases = aliasesText.split(',').map((alias) => alias.trim());
  if (!aliases.length || aliases.some((alias) => !alias) || !responseText) {
    throw new ChatCommandError('Los alias y la respuesta son obligatorios.');
  }

  const requiredRole = permission || UserRole.BASIC;
  if (/^url\s*=/i.test(responseText)) {
    if (argumentSeparator !== undefined || optionalArguments) {
      throw new ChatCommandError('En un comando con request, separator y optional van dentro de url=(...).');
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
      throw new ChatCommandError(error instanceof Error ? error.message : 'Definición de request inválida.');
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
    throw new ChatCommandError(error instanceof Error ? error.message : 'Definición de comando inválida.');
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
    throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de evento inválido.');
  }
  if (sections.length < 2 || sections.length > 3) {
    throw new ChatCommandError('Usá evento / acción [ / descripción ].');
  }

  const eventKey = sanitizeChatMessageText(sections[0] || '').trim();
  const action = sanitizeChatMessageText(sections[1] || '').trim();
  const description = sanitizeChatMessageText(sections[2] || '').trim();
  if (!eventKey || !action) throw new ChatCommandError('El evento y su acción son obligatorios.');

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
    throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de timer inválido.');
  }
  if (sections.length < 3 || sections.length > 4) {
    throw new ChatCommandError('Usá nombre / minutos / acción [ / descripción ].');
  }
  const [name, minutes, action, description = ''] = sections.map((section) => sanitizeChatMessageText(section).trim());
  if (!name || !minutes || !action) throw new ChatCommandError('El nombre, los minutos y la acción del timer son obligatorios.');
  return { name, minutes, action: normalizeChatAction(action), description };
};

/**
 * Normalizes an event or timer action: url=... becomes an endpoint, {command=(!alias ...)} must
 * reference an existing command, and any other text is kept as a template.
 */
const normalizeChatAction = (rawAction: string): string => {
  let action = rawAction;
  if (/^url\s*=/i.test(action)) {
    try {
      action = JSON.stringify(parseChatCommandRequestDirective(action));
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Definición de request inválida.');
    }
  } else if (/^\{\s*command\s*=\s*\(/i.test(action)) {
    const commandReferencePattern = new RegExp(
      `^\\{\\s*command\\s*=\\s*\\(\\s*!([a-z0-9]+)(?:\\s+([\\s\\S]*?))?\\s*\\)\\s*\\}$`,
      'i',
    );
    const commandMatch = commandReferencePattern.exec(action);
    if (!commandMatch) {
      throw new ChatCommandError(`Envolvé la llamada al comando con {command=(...)}, por ejemplo {command=(!onsub ${CHAT_EVENT_DATA_ARGUMENT})}.`);
    }
    const alias = `!${commandMatch[1].toLowerCase()}`;
    const commandArguments = commandMatch[2]?.trim() || '';
    if (alias === ALLOW_MODS_ADMIN_COMMANDS_KEY) {
      throw new ChatCommandError(`${ALLOW_MODS_ADMIN_COMMANDS_KEY} solo se puede usar desde el chat.`);
    }
    const builtin = BUILTIN_COMMANDS.includes(alias);
    if (!getChatCommand(getConfiguredChatCommandOwnerTwitchId(), alias) && !builtin) {
      throw new ChatCommandError(`No encontré el comando ${alias}.`);
    }
    action = `{command=(${alias}${commandArguments ? ` ${commandArguments}` : ''})}`;
  } else if (action.startsWith('!')) {
    throw new ChatCommandError('Las referencias a comandos deben escribirse como {command=(!alias argumentos)}.');
  }
  return action;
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
    throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de valor predeterminado inválido.');
  }
  if (sections.length < 3) {
    throw new ChatCommandError('Usá comando[.campo] / clave / valor predeterminado [ / ... ].');
  }
  const targetMatch = sections[0].trim().match(/^!?([a-z0-9]+)(?:\.([a-z][a-z0-9_]*))?$/i);
  if (!targetMatch) throw new ChatCommandError('El comando debe ser un alias válido, opcionalmente seguido por .campo.');

  const parsePart = (rawPart: string, splitArray: boolean): string | string[] => {
    const part = rawPart.trim();
    const quoted = part.match(/^(['"])([\s\S]*)\1$/);
    const valuePart = sanitizeChatMessageText(
      quoted ? quoted[2].replace(/\\(['"])/g, '$1') : part,
    ).replace(/\s+/g, ' ').trim();
    if (!valuePart) throw new ChatCommandError('Los valores predeterminados no pueden estar vacíos.');
    if (!quoted && splitArray && valuePart.includes(',')) {
      const values = valuePart.split(',').map((item) => item.trim());
      if (values.some((item) => !item)) throw new ChatCommandError('Los arrays no pueden contener valores vacíos.');
      return values;
    }
    return valuePart;
  };
  const lookupValue = parsePart(sections[1], false);
  if (Array.isArray(lookupValue)) throw new ChatCommandError('La clave de búsqueda debe ser un único valor.');
  const values = sections.slice(2).map((part) => parsePart(part, true));
  const isVoidArguments = lookupValue.toLowerCase() === CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP;
  if (!targetMatch[2] && !isVoidArguments && (values.length !== 1 || Array.isArray(values[0]))) {
    throw new ChatCommandError('Un comando sin .campo debe tener un único parámetro y un solo valor de respuesta.');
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
    throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de eliminación inválido.');
  }
  if (sections.length > 2 || !sections[0]) {
    throw new ChatCommandError('Usá comando[.campo] [/ clave].');
  }
  const targetMatch = sections[0].trim().match(/^!?([a-z0-9]+)(?:\.([a-z][a-z0-9_]*))?$/i);
  if (!targetMatch) throw new ChatCommandError('El comando debe ser un alias válido, opcionalmente seguido por .campo.');
  const lookupValue = sections[1]
    ? sanitizeChatMessageText(sections[1]).replace(/\s+/g, ' ').trim()
    : undefined;
  if (sections[1] && !lookupValue) throw new ChatCommandError('La clave de búsqueda no es válida.');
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
    throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de descripción inválido.');
  }
  const alias = sections[0]?.trim() || '';
  if (!/^!?[a-z0-9]+$/i.test(alias)) {
    throw new ChatCommandError('Indicá un alias válido para el comando.');
  }
  const description = sanitizeChatMessageText(sections.slice(1).join(' / '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!description) throw new ChatCommandError('La descripción no puede estar vacía.');
  return { alias, description };
};

const BROADCASTER_ACTIONS: {
  [command: string]: ActionsType;
} = {
  [START_STREAM_KEY]: async ({ chat, value }) => {
    const isOnline = await Stream.shared.fetchStreamOnline();
    if (isOnline) {
      chat.say(BROADCAST_USERNAME, START_ACTION_ERROR);

      return;
    }

    const timeToStartMinFromMessage = Number(value?.trim()) || BASE_STREAM_START_TIME_MIN;
    const timeToStartMin = Number.isInteger(timeToStartMinFromMessage)
      ? timeToStartMinFromMessage
      : BASE_STREAM_START_TIME_MIN;

    sendEventStartStream(timeToStartMin);
    const chatMessage = START_ACTION_SUCCESS.replace(STRING_PARAM, timeToStartMin.toString());
    chat.say(BROADCAST_USERNAME, chatMessage);
    logger.info(chatMessage);

    // The reminder is scheduled instead of awaited, so callers such as templates do not wait for it.
    void delay(timeToStartMin * 60 * 1000 * 0.8).then(() => { // 80% of min to ms
      chat.say(BROADCAST_USERNAME, STREAM_START_ALERT_LONG);
      logger.info(STREAM_START_ALERT_LONG);
    });
  },
  [VIP_KEY]: async ({ chat, value }) => {
    if (!value) return;

    await twoWeeksVipRequest(chat, value?.trim());
  },
  [ADD_COMMAND_KEY]: async ({ chat, value }) => {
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
        BROADCAST_USERNAME,
        aliases,
        definition,
        description,
        requiredRole,
        isSubcommand,
      );
      chat.say(BROADCAST_USERNAME, `Comando agregado: ${command.aliases.map((alias) => `!${alias}`).join(' ')}`);
    } catch (error) {
      if (error instanceof ChatCommandError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }

      if (error instanceof Error && /endpoint/i.test(error.message)) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }

      logger.error('Failed to add chat command:', error);
      chat.say(BROADCAST_USERNAME, 'No pude guardar el comando por un error interno.');
    }
  },
  [ADD_LIST_KEY]: async ({ chat, value }) => {
    try {
      const sections = splitTopLevelCommandSections(value || '');
      if (sections.length > 2 || !sections[0]) throw new ChatCommandError('Usá !addlist nombre_de_lista [/ {"key":"...","value":"..."}].');
      let initialItem: unknown;
      if (sections[1]) {
        try { initialItem = JSON.parse(sections[1]); } catch { throw new ChatCommandError('El elemento inicial debe ser un objeto JSON válido.'); }
      }
      await createChatList(getConfiguredChatCommandOwnerTwitchId(), sections[0], initialItem);
      chat.say(BROADCAST_USERNAME, 'true');
    } catch (error) {
      if (error instanceof ChatCommandError) { chat.say(BROADCAST_USERNAME, 'false'); return; }
      logger.error('Failed to create chat list:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [ADD_LIST_ITEM_KEY]: async ({ chat, value }) => {
    try {
      const sections = splitTopLevelCommandSections(value || '');
      if (sections.length !== 2 || !sections[0]) throw new ChatCommandError('Usá !addlistitem nombre / {"key":"...","value":"..."}.');
      let item: unknown;
      try { item = JSON.parse(sections[1]); } catch { throw new ChatCommandError('El elemento debe ser un objeto JSON válido.'); }
      const inserted = await addUniqueChatListItem(getConfiguredChatCommandOwnerTwitchId(), sections[0], item);
      chat.say(BROADCAST_USERNAME, String(inserted !== false));
    } catch (error) {
      if (error instanceof ChatCommandError) { chat.say(BROADCAST_USERNAME, 'false'); return; }
      logger.error('Failed to add chat list item:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [REMOVE_LIST_ITEM_KEY]: async ({ chat, value }) => {
    try {
      const sections = splitTopLevelCommandSections(value || '');
      if (sections.length !== 2 || !sections[0] || !sections[1]) throw new ChatCommandError('Usá !removelistitem nombre / key.');
      const removed = await removeChatListItem(getConfiguredChatCommandOwnerTwitchId(), sections[0], sections[1]);
      chat.say(BROADCAST_USERNAME, String(removed));
    } catch (error) {
      if (error instanceof ChatCommandError) { chat.say(BROADCAST_USERNAME, 'false'); return; }
      logger.error('Failed to remove chat list item:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [UPDATE_LIST_ITEM_KEY]: async ({ chat, value }) => {
    try {
      const sections = splitTopLevelCommandSections(value || '');
      if (sections.length !== 3 || !sections[0] || !sections[1]) throw new ChatCommandError('Usá !updatelistitem nombre / key / {"campo":"valor"}.');
      let changes: unknown;
      try { changes = JSON.parse(sections[2]); } catch { throw new ChatCommandError('Los cambios deben ser un objeto JSON válido.'); }
      const updated = await updateChatListItem(getConfiguredChatCommandOwnerTwitchId(), sections[0], sections[1], changes);
      chat.say(BROADCAST_USERNAME, String(updated));
    } catch (error) {
      if (error instanceof ChatCommandError) { chat.say(BROADCAST_USERNAME, 'false'); return; }
      logger.error('Failed to update chat list item:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [REMOVE_LIST_KEY]: async ({ chat, value }) => {
    try {
      const name = (value || '').trim();
      if (!name) throw new ChatCommandError('Indicá el nombre de la lista.');
      const removed = await removeChatList(getConfiguredChatCommandOwnerTwitchId(), name);
      chat.say(BROADCAST_USERNAME, String(removed));
    } catch (error) {
      if (error instanceof ChatCommandError) { chat.say(BROADCAST_USERNAME, 'false'); return; }
      logger.error('Failed to remove chat list:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [CLEAN_LIST_KEY]: async ({ chat, value }) => {
    try {
      const name = (value || '').trim();
      if (!name) throw new ChatCommandError('Indicá el nombre de la lista.');
      await cleanChatList(getConfiguredChatCommandOwnerTwitchId(), name);
      chat.say(BROADCAST_USERNAME, 'true');
    } catch (error) {
      if (error instanceof ChatCommandError) { chat.say(BROADCAST_USERNAME, 'false'); return; }
      logger.error('Failed to clean chat list:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [LIST_ON_KEY]: async ({ chat, value }) => {
    const name = (value || '').trim();
    if (!name) { chat.say(BROADCAST_USERNAME, 'false'); return; }
    try {
      chat.say(BROADCAST_USERNAME, String(await setChatListAvailability(getConfiguredChatCommandOwnerTwitchId(), name, true)));
    } catch (error) {
      logger.error('Failed to activate chat list:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [LIST_OFF_KEY]: async ({ chat, value }) => {
    const name = (value || '').trim();
    if (!name) { chat.say(BROADCAST_USERNAME, 'false'); return; }
    try {
      chat.say(BROADCAST_USERNAME, String(await setChatListAvailability(getConfiguredChatCommandOwnerTwitchId(), name, false)));
    } catch (error) {
      logger.error('Failed to deactivate chat list:', error);
      chat.say(BROADCAST_USERNAME, 'false');
    }
  },
  [ALLOW_MODS_ADMIN_COMMANDS_KEY]: async ({ chat, value }) => {
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    const option = (value || '').trim().toLowerCase();
    if (option !== 'on' && option !== 'off') {
      const state = getChannelSettings(ownerId).allowModAdminCommands ? 'on' : 'off';
      chat.say(BROADCAST_USERNAME, `Los mods ${state === 'on' ? 'pueden' : 'no pueden'} usar los comandos de administración (${state}). Usá ${ALLOW_MODS_ADMIN_COMMANDS_KEY} on|off para cambiarlo.`);
      return;
    }
    try {
      await setAllowModAdminCommands(ownerId, option === 'on');
      chat.say(BROADCAST_USERNAME, option === 'on'
        ? 'Listo: los mods ya pueden usar los comandos de administración.'
        : 'Listo: los comandos de administración vuelven a ser solo del broadcaster.');
    } catch (error) {
      logger.error('Failed to change admin command permissions:', error);
      chat.say(BROADCAST_USERNAME, 'No pude guardar el cambio por un error interno.');
    }
  },
  [ADD_EVENT_KEY]: async ({ chat, value }) => {
    try {
      const event = parseAddEvent(value || '');
      const savedEvent = await addChatEvent(
        getConfiguredChatCommandOwnerTwitchId(),
        event.sourceType,
        event.eventKey,
        event.action,
        event.description,
      );
      chat.say(BROADCAST_USERNAME, `Evento agregado: ${savedEvent.eventKey}.`);
    } catch (error) {
      if (error instanceof ChatCommandError || error instanceof ChatEventError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }

      logger.error('Failed to add chat event:', error);
      chat.say(BROADCAST_USERNAME, 'No pude guardar el evento por un error interno.');
    }
  },
  [REMOVE_EVENT_KEY]: async ({ chat, value }) => {
    try {
      const eventKey = sanitizeChatMessageText(value || '').trim();
      if (!eventKey) throw new ChatEventError('Indicá el evento que querés eliminar.');
      const { sourceType, eventKey: normalizedKey } = getChatEventSourceType(eventKey);
      await removeChatEvent(getConfiguredChatCommandOwnerTwitchId(), sourceType, normalizedKey);
      chat.say(BROADCAST_USERNAME, `Evento eliminado: ${normalizedKey}.`);
    } catch (error) {
      if (error instanceof ChatEventError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }
      logger.error('Failed to remove chat event:', error);
      chat.say(BROADCAST_USERNAME, 'No pude eliminar el evento por un error interno.');
    }
  },
  [ADD_TIMER_KEY]: async ({ chat, value }) => {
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
      chat.say(BROADCAST_USERNAME, `Timer agregado: ${savedTimer.name}, cada ${savedTimer.intervalMinutes} min.`);
    } catch (error) {
      if (error instanceof ChatCommandError || error instanceof ChatTimerError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }
      logger.error('Failed to add chat timer:', error);
      chat.say(BROADCAST_USERNAME, 'No pude guardar el timer por un error interno.');
    }
  },
  [REMOVE_TIMER_KEY]: async ({ chat, value }) => {
    try {
      const name = (value || '').trim();
      if (!name) throw new ChatTimerError('Indicá el timer que querés eliminar.');
      const removedName = await removeChatTimer(getConfiguredChatCommandOwnerTwitchId(), name);
      await reloadChatTimers();
      chat.say(BROADCAST_USERNAME, `Timer eliminado: ${removedName}.`);
    } catch (error) {
      if (error instanceof ChatTimerError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }
      logger.error('Failed to remove chat timer:', error);
      chat.say(BROADCAST_USERNAME, 'No pude eliminar el timer por un error interno.');
    }
  },
  [ADD_COMMAND_DESCRIPTION_KEY]: async ({ chat, value }) => {
    try {
      const { alias, description } = parseCommandDescription(value || '');
      const command = await updateChatCommandDescription(
        getConfiguredChatCommandOwnerTwitchId(),
        alias,
        description,
      );
      chat.say(
        BROADCAST_USERNAME,
        `Descripción actualizada para ${command.aliases.map((commandAlias) => `!${commandAlias}`).join(', ')}.`,
      );
    } catch (error) {
      if (error instanceof ChatCommandError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }

      logger.error('Failed to update chat command description:', error);
      chat.say(BROADCAST_USERNAME, 'No pude actualizar la descripción por un error interno.');
    }
  },
  [ADD_COMMAND_DEFAULT_VALUE_KEY]: async ({ chat, value }) => {
    try {
      const { alias, targetField, lookupValue, values } = parseDefaultValueParts(value || '');
      const ownerId = getConfiguredChatCommandOwnerTwitchId();
      const command = getChatCommand(ownerId, alias);
      if (!command) throw new ChatCommandError(`No encontré el comando !${alias}.`);

      let storedValues: Record<string, string | string[]>;
      let storedTargetField: string;
      const { definition } = command;
      if (lookupValue.toLowerCase() === CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP) {
        if (targetField) {
          throw new ChatCommandError('VOID_ARGUMENTS no acepta .campo.');
        }
        const requiredArguments = getChatCommandPositionalArgumentNames(definition);
        if (
          requiredArguments.length === 0
          || requiredArguments.length !== values.length
          || values.some((argument) => Array.isArray(argument))
        ) {
          throw new ChatCommandError('VOID_ARGUMENTS requiere un valor por cada argumento obligatorio, en el orden del comando.');
        }
        storedValues = {};
        requiredArguments.forEach((name, index) => {
          const argument = values[index];
          if (typeof argument !== 'string') {
            throw new ChatCommandError('VOID_ARGUMENTS solo acepta valores de texto individuales.');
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
          throw new ChatCommandError(error instanceof Error ? error.message : 'Los valores predeterminados no son válidos.');
        }
        storedTargetField = targetField;
      } else {
        const argumentNames = getChatCommandArgumentNames(definition);
        const requiredArguments = getChatCommandPositionalArgumentNames(definition);
        if (argumentNames.length !== 1 || requiredArguments.length !== 1 || typeof values[0] !== 'string') {
          throw new ChatCommandError('Sin .campo, el comando debe tener un único parámetro y un solo valor de respuesta.');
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
      chat.say(BROADCAST_USERNAME, `Valor predeterminado agregado para !${alias} (${lookupValue}).`);
    } catch (error) {
      if (error instanceof ChatCommandError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }
      logger.error('Failed to add chat command default value:', error);
      chat.say(BROADCAST_USERNAME, 'No pude guardar el valor predeterminado por un error interno.');
    }
  },
  [REMOVE_DEFAULT_VALUE_KEY]: async ({ chat, value }) => {
    try {
      const { alias, targetField, lookupValue } = parseDefaultValueRemoval(value || '');
      const removedCount = await removeChatCommandDefaultValue(
        getConfiguredChatCommandOwnerTwitchId(),
        alias,
        targetField,
        lookupValue,
      );
      if (removedCount === 0) {
        chat.say(BROADCAST_USERNAME, `No encontré valores predeterminados para !${alias}.`);
        return;
      }
      chat.say(BROADCAST_USERNAME, `Eliminé ${removedCount} valor(es) predeterminado(s) de !${alias}.`);
    } catch (error) {
      if (error instanceof ChatCommandError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }
      logger.error('Failed to remove chat command default value:', error);
      chat.say(BROADCAST_USERNAME, 'No pude eliminar el valor predeterminado por un error interno.');
    }
  },
  [REMOVE_COMMAND_KEY]: async ({ chat, value }) => {
    const aliases = (value || '').trim().split(/\s+/).filter(Boolean);
    if (aliases.length !== 1) {
      chat.say(BROADCAST_USERNAME, getCommandHelp(REMOVE_COMMAND_KEY));
      return;
    }

    try {
      const removed = await removeChatCommand(
        getConfiguredChatCommandOwnerTwitchId(),
        aliases[0],
      );
      if (!removed) {
        chat.say(BROADCAST_USERNAME, `No encontré el alias ${aliases[0]}.`);
        return;
      }

      const displayedAlias = `!${removed.alias}`;
      const result = removed.valueDeleted
        ? `Alias eliminado: ${displayedAlias}. También eliminé su respuesta porque no tenía otros alias.`
        : `Alias eliminado: ${displayedAlias}. La respuesta se conserva porque todavía tiene otros alias.`;
      chat.say(BROADCAST_USERNAME, result);
    } catch (error) {
      if (error instanceof ChatCommandError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }

      logger.error('Failed to remove chat command alias:', error);
      chat.say(BROADCAST_USERNAME, 'No pude eliminar el alias por un error interno.');
    }
  },
};

export default BROADCASTER_ACTIONS;
