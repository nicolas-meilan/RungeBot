import { sendEventStartStream } from '../services/botEvents';
import {
  ADD_COMMAND_KEY,
  ADD_DEFAULT_VALUE_KEY,
  REMOVE_COMMAND_KEY,
  REMOVE_DEFAULT_VALUE_KEY,
  STREAM_START_ALERT_LONG,
  START_ACTION_ERROR,
  START_ACTION_SUCCESS,
  START_STREAM_KEY,
  STRING_PARAM,
  COMMAND_DELIMITER,
  VIP_KEY,
  AI_EXTERNAL_INFORMATION_DISABLED_MESSAGE,
  AI_EXTERNAL_INFORMATION_ENABLED_MESSAGE,
  AI_EXTERNAL_INFORMATION_OFF_KEY,
  AI_EXTERNAL_INFORMATION_ON_KEY,
} from '../configuration/chat';
import logger from '../utils/logger';
import Stream from '../Stream';
import { BASE_STREAM_START_TIME_MIN } from '../configuration/botEvents';
import { delay } from '../utils/system';
import { ActionsType } from './type';
import { twoWeeksVipRequest } from './powerups';
import { setAiExternalInformationEnabled } from '../services/aiService/aiConfig';
import { getCommandHelp } from '../configuration/commandDescriptions';
import { UserRole } from './userRoles';
import {
  addChatCommand,
  addChatCommandDefaultValue,
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  ChatCommandError,
  getChatCommand,
  getConfiguredChatCommandOwnerTwitchId,
  removeChatCommandDefaultValue,
  removeChatCommand,
} from '../db/chatCommands';
import {
  ChatCommandEndpoint,
  getChatCommandEndpointArgumentNames,
  getChatCommandEndpointDefaultValues,
  parseUrlFetchDirective,
  parseStoredChatCommandEndpoint,
  splitTopLevelCommandSections,
} from '../services/chatCommandEndpoints';
import { sanitizeChatMessageText } from '../utils/chatMessage';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

const parseCommandPermission = (value?: string): UserRole => {
  const permission = (value || 'BASIC')
    .trim()
    .replace(/^(?:permission|role)\s*[:=]\s*/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  const aliases: Record<string, UserRole> = {
    ALL: UserRole.BASIC,
    TODOS: UserRole.BASIC,
    PUBLIC: UserRole.BASIC,
    PUBLICO: UserRole.BASIC,
    SUB: UserRole.SUBSCRIPTOR,
    SUBSCRIBER: UserRole.SUBSCRIPTOR,
    SUSCRIPTOR: UserRole.SUBSCRIPTOR,
    MODERATOR: UserRole.MOD,
    MODERADOR: UserRole.MOD,
    BROADCASTER: UserRole.BROADCASTER,
    STREAMER: UserRole.BROADCASTER,
  };
  const normalized = aliases[permission] || permission;
  if (!Object.values(UserRole).includes(normalized as UserRole)) {
    throw new ChatCommandError('Permiso inválido. Usá BASIC, SUBSCRIPTOR, VIP, MOD, BOT o BROADCASTER.');
  }
  return normalized as UserRole;
};

const parseAddCommand = (value: string): {
  aliases: string[];
  response: string | ChatCommandEndpoint;
  description: string;
  kind: 'text' | 'endpoint';
  requiredRole: UserRole;
  isSubcommand: boolean;
} => {
  const firstSeparatorIndex = value.indexOf(COMMAND_DELIMITER);
  const startsWithEndpoint = firstSeparatorIndex >= 0
    && value.slice(firstSeparatorIndex + 1).trimStart().startsWith('$(');
  const descriptionMarker = startsWithEndpoint ? undefined : value.match(/\/\s*description\s*:/i);
  let aliasesText = '';
  let responseText = '';
  let descriptionParts: string[] = [];
  let permission: UserRole | undefined;
  let isSubcommand = false;
  let subcommandFlagWasSet = false;

  const parseDescriptionAndOptions = (sections: string[]): string => {
    let lastDescriptionIndex = sections.length;
    for (let index = sections.length - 1; index > 0; index -= 1) {
      const option = sections[index].trim();
      const subcommandMatch = option.match(/^subcommand(?:\s*[:=]\s*(true|false))?$/i);
      if (subcommandMatch) {
        if (subcommandFlagWasSet) throw new ChatCommandError('La opción subcommand está duplicada.');
        subcommandFlagWasSet = true;
        isSubcommand = subcommandMatch[1]?.toLowerCase() !== 'false';
        lastDescriptionIndex = index;
        continue;
      }

      if (/^(?:permission|role)\s*[:=]/i.test(option)) {
        if (permission) throw new ChatCommandError('El permiso de ejecución está duplicado.');
        permission = parseCommandPermission(option);
        lastDescriptionIndex = index;
        continue;
      }

      try {
        const parsedPermission = parseCommandPermission(option);
        if (permission) throw new ChatCommandError('El permiso de ejecución está duplicado.');
        permission = parsedPermission;
        lastDescriptionIndex = index;
      } catch (error) {
        if (error instanceof ChatCommandError && /duplicado/.test(error.message)) throw error;
        break;
      }
    }
    return sections.slice(0, lastDescriptionIndex).join(' / ').trim();
  };

  if (descriptionMarker?.index !== undefined) {
    const prefix = value.slice(0, descriptionMarker.index);
    const responseSeparatorIndex = prefix.indexOf(COMMAND_DELIMITER);
    if (responseSeparatorIndex < 0) throw new ChatCommandError('Falta separar los alias y la respuesta con /.');
    aliasesText = prefix.slice(0, responseSeparatorIndex).trim();
    responseText = prefix.slice(responseSeparatorIndex + 1).trim();
    descriptionParts = splitTopLevelCommandSections(value.slice(
      descriptionMarker.index + descriptionMarker[0].length,
    ));
  } else {
    let sections: string[];
    try {
      sections = splitTopLevelCommandSections(value);
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Formato de comando inválido.');
    }
    if (sections.length < 3) {
      throw new ChatCommandError('Usá alias / respuesta o endpoint / descripción / opciones opcionales.');
    }
    [aliasesText, responseText] = sections;
    descriptionParts = sections.slice(2);
  }

  const description = parseDescriptionAndOptions(descriptionParts);
  const aliases = aliasesText.split(',').map((alias) => alias.trim());
  if (!aliases.length || aliases.some((alias) => !alias) || !responseText || !description) {
    throw new ChatCommandError('Los alias, la respuesta y la descripción son obligatorios.');
  }

  const requiredRole = permission || UserRole.BASIC;
  if (responseText.startsWith('$(')) {
    try {
      return {
        aliases,
        response: parseUrlFetchDirective(responseText),
        description,
        kind: 'endpoint',
        requiredRole,
        isSubcommand,
      };
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Definición de endpoint inválida.');
    }
  }

  return { aliases, response: responseText, description, kind: 'text', requiredRole, isSubcommand };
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
  if (!targetMatch[2] && (values.length !== 1 || Array.isArray(values[0]))) {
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

    await delay(timeToStartMin * 60 * 1000 * 0.8); // 80% of min to ms

    chat.say(BROADCAST_USERNAME, STREAM_START_ALERT_LONG);
    logger.info(STREAM_START_ALERT_LONG);
  },
  [VIP_KEY]: async ({ chat, value }) => {
    if (!value) return;

    await twoWeeksVipRequest(chat, value?.trim());
  },
  [AI_EXTERNAL_INFORMATION_ON_KEY]: async ({ chat }) => {
    setAiExternalInformationEnabled(true);
    chat.say(BROADCAST_USERNAME, AI_EXTERNAL_INFORMATION_ENABLED_MESSAGE);
  },
  [AI_EXTERNAL_INFORMATION_OFF_KEY]: async ({ chat }) => {
    setAiExternalInformationEnabled(false);
    chat.say(BROADCAST_USERNAME, AI_EXTERNAL_INFORMATION_DISABLED_MESSAGE);
  },
  [ADD_COMMAND_KEY]: async ({ chat, value }) => {
    try {
      const {
        aliases,
        response,
        description,
        kind,
        requiredRole,
        isSubcommand,
      } = parseAddCommand(value || '');
      const command = await addChatCommand(
        getConfiguredChatCommandOwnerTwitchId(),
        BROADCAST_USERNAME,
        aliases,
        response,
        description,
        kind,
        requiredRole,
        isSubcommand,
      );
      chat.say(BROADCAST_USERNAME, `Comando agregado: ${command.aliases.map((alias) => `!${alias}`).join(' ')}`);
    } catch (error) {
      if (error instanceof ChatCommandError) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }

      if (error instanceof Error && /urlfetch|endpoint/i.test(error.message)) {
        chat.say(BROADCAST_USERNAME, error.message);
        return;
      }

      logger.error('Failed to add chat command:', error);
      chat.say(BROADCAST_USERNAME, 'No pude guardar el comando por un error interno.');
    }
  },
  [ADD_DEFAULT_VALUE_KEY]: async ({ chat, value }) => {
    try {
      const { alias, targetField, lookupValue, values } = parseDefaultValueParts(value || '');
      const ownerId = getConfiguredChatCommandOwnerTwitchId();
      const command = getChatCommand(ownerId, alias);
      if (!command) throw new ChatCommandError(`No encontré el comando !${alias}.`);

      let storedValues: Record<string, string | string[]>;
      let storedTargetField: string;
      if (targetField) {
        if (command.kind !== 'endpoint') {
          throw new ChatCommandError('Los valores asociados a .campo requieren un comando endpoint.');
        }
        try {
          storedValues = getChatCommandEndpointDefaultValues(
            parseStoredChatCommandEndpoint(command.value),
            targetField,
            values,
          );
        } catch (error) {
          throw new ChatCommandError(error instanceof Error ? error.message : 'Los valores predeterminados no son válidos.');
        }
        storedTargetField = targetField;
      } else {
        if (command.kind !== 'endpoint') {
          throw new ChatCommandError('Los valores sin .campo requieren un comando endpoint de un solo parámetro.');
        }
        const endpoint = parseStoredChatCommandEndpoint(command.value);
        const optionalArguments = new Set((endpoint.optionalArguments || []).map((name) => name.toLowerCase()));
        const argumentNames = getChatCommandEndpointArgumentNames(endpoint);
        const requiredArguments = [...argumentNames]
          .filter((name) => !optionalArguments.has(name));
        if (argumentNames.size !== 1 || requiredArguments.length !== 1 || typeof values[0] !== 'string') {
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
