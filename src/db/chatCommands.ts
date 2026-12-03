import db from './index';
import { ensureUser as ensureTwitchUser } from './users';
import { loadSeedCommands } from './seeds/chatCommandData';
import {
  BOT_MESSAGES_CONFIG,
  BROADCASTER_MESSAGES_CONFIG,
  MODS_ACTIONS_CONFIG,
  USERS_ACTIONS_CONFIG,
  VIP_ACTIONS_CONFIG,
} from '../configuration/chat';
import { UserRole } from '../actions/userRoles';
import {
  getAllowedViewerRoles,
  getBuiltinCommandRoleGroups,
  getCommandPermissionRoleId,
  initializeCommandPermissions,
  isCommandPermissionRole,
  parseCommandPermissionRole,
} from './commandPermissions';
import {
  ChatCommandEndpoint,
  ChatCommandText,
  getChatCommandEndpointPositionalArgumentNames,
  parseChatCommandEndpointValue,
  parseChatCommandTextValue,
  validateChatCommandEndpoint,
} from '../services/chatCommandExecutor';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { sanitizeChatMessageText } from '../utils/chatMessage';

export const CHAT_COMMAND_DEFAULT_RESULT_FIELD = '$result';
export const CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD = '$arguments';
export const CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP = 'void_arguments';
const DEFAULT_VALUE_RESULT_FIELD = CHAT_COMMAND_DEFAULT_RESULT_FIELD;
const DEFAULT_ARGUMENTS_FIELD = CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD;

export type ChatCommand = {
  id: number;
  userId: number;
  twitchId: string;
  username: string;
  aliases: string[];
  value: string;
  description: string;
  requiredRole: UserRole;
  isSubcommand: boolean;
};
export type ChatCommandDefaultValues = {
  result?: string;
  arguments?: Record<string, string | string[]>;
  body: Record<string, string | string[]>;
};

type AliasRow = {
  alias: string;
  command_value_id: number;
  user_id: number;
  twitch_id: string;
  username: string;
  value: string;
  description: string;
  required_role: string | null;
  is_subcommand: number;
};

export class ChatCommandError extends Error {}

const commandByUserAndAlias = new Map<string, ChatCommand>();
let initialization: Promise<void> | undefined;
let permissionInitialization: Promise<void> | undefined;
let mutationQueue = Promise.resolve();

const reservedAliases = new Set([
  ...USERS_ACTIONS_CONFIG,
  ...VIP_ACTIONS_CONFIG,
  ...MODS_ACTIONS_CONFIG,
  ...BOT_MESSAGES_CONFIG,
  ...BROADCASTER_MESSAGES_CONFIG,
].map((alias) => alias.trim().toLowerCase().replace(/^!/, '')));

export const getConfiguredChatCommandOwner = () => {
  const twitchId = process.env.BROADCAST_ACCOUNT_ID?.trim() || '';
  const username = normalizeTwitchUsername(process.env.BROADCAST_USERNAME || '') || '';
  if (!twitchId || !username) {
    throw new Error('BROADCAST_ACCOUNT_ID and BROADCAST_USERNAME must be configured for chat commands.');
  }
  return { twitchId, username };
};

const cacheKey = (twitchId: string, alias: string): string => `${twitchId}:${alias}`;

const normalizeAlias = (alias: string): string => {
  const normalized = alias.trim().toLowerCase().replace(/^!/, '');
  if (!/^[a-z0-9]+$/.test(normalized)) {
    throw new ChatCommandError(`El alias "${alias}" no es válido.`);
  }
  return normalized;
};

const commandAlias = (alias: string): string | undefined => {
  const formatted = alias.trim().toLowerCase();
  const normalized = formatted.replace(/^!/, '');
  return /^[a-z0-9]+$/.test(normalized) ? normalized : undefined;
};

const run = (query: string, params: unknown[] = []): Promise<{ lastID: number; changes: number }> => new Promise((resolve, reject) => {
  db.run(query, params, function (error) {
    if (error) {
      reject(error);
      return;
    }
    resolve({ lastID: this.lastID, changes: this.changes });
  });
});

const all = <T>(query: string, params: unknown[] = []): Promise<T[]> => new Promise((resolve, reject) => {
  db.all<T>(query, params, (error, rows) => {
    if (error) {
      reject(error);
      return;
    }
    resolve(rows);
  });
});

const getBuiltinCommandPermissionSeeds = (): Array<{ alias: string; requiredRole: UserRole }> => {
  const permissions = new Map<string, UserRole>();
  const commandGroups: Record<string, string[]> = {
    vip: VIP_ACTIONS_CONFIG,
    moderators: MODS_ACTIONS_CONFIG,
    bot: BOT_MESSAGES_CONFIG,
    broadcaster: BROADCASTER_MESSAGES_CONFIG,
    users: USERS_ACTIONS_CONFIG,
  };
  for (const { group, requiredRole } of getBuiltinCommandRoleGroups()) {
    const aliases = commandGroups[group];
    if (!aliases) throw new Error(`Unknown built-in command group "${group}".`);
    for (const alias of aliases) {
      const normalizedAlias = alias.trim().toLowerCase().replace(/^!/, '');
      if (!permissions.has(normalizedAlias)) permissions.set(normalizedAlias, requiredRole);
    }
  }
  return [...permissions].map(([alias, requiredRole]) => ({ alias, requiredRole }));
};

export const initializeChatCommandPermissions = (): Promise<void> => {
  permissionInitialization ||= (async () => {
    await run('BEGIN IMMEDIATE');
    try {
      await initializeCommandPermissions(getBuiltinCommandPermissionSeeds());
      await run('COMMIT');
    } catch (error) {
      await run('ROLLBACK');
      throw error;
    }
  })();
  return permissionInitialization;
};

const ensureUser = async (twitchId: string, username: string): Promise<number> => (
  (await ensureTwitchUser(twitchId, username)).id
);

const getUserId = async (twitchId: string): Promise<number> => {
  const rows = await all<{ id: number }>('SELECT id FROM "user" WHERE twitch_id = ?', [twitchId]);
  if (!rows[0]) throw new Error(`Twitch user ${twitchId} is not registered for chat commands.`);
  return rows[0].id;
};

const ensureConfiguredOwner = async (): Promise<void> => {
  const { twitchId, username } = getConfiguredChatCommandOwner();
  await ensureUser(twitchId, username);
};

export const sanitizeChatCommandDefaultText = (value: string): string => sanitizeChatMessageText(value)
  .replace(/\s+/g, ' ')
  .trim();

export const normalizeChatCommandDefaultLookup = (value: string): string =>
  sanitizeChatCommandDefaultText(value).toLowerCase();

export const refreshChatCommandCache = async (): Promise<void> => {
  const rows = await all<AliasRow>(`
    SELECT aliases.user_id, users.twitch_id, users.username, aliases.alias,
      aliases.chat_command_value_id AS command_value_id,
      values_table.value, values_table.description,
      permission_role.role_key AS required_role, values_table.is_subcommand
    FROM chat_command_alias AS aliases
    JOIN chat_command_value AS values_table
      ON values_table.id = aliases.chat_command_value_id
    LEFT JOIN chat_permission_role AS permission_role
      ON permission_role.id = values_table.required_role_id
    JOIN "user" AS users ON users.id = aliases.user_id
    ORDER BY aliases.alias
  `);
  const commandsById = new Map<string, ChatCommand>();

  for (const row of rows) {
    const requiredRole = row.required_role
      ? parseCommandPermissionRole(row.required_role)
      : undefined;
    if (
      !requiredRole
      || (row.is_subcommand !== 0 && row.is_subcommand !== 1)
    ) {
      throw new Error(`Chat command ${row.command_value_id} has invalid permission metadata.`);
    }
    parseChatCommandEndpointValue(row.value);
    if (reservedAliases.has(row.alias)) continue;
    const key = `${row.twitch_id}:${row.command_value_id}`;
    const command = commandsById.get(key) || {
      id: row.command_value_id,
      userId: row.user_id,
      twitchId: row.twitch_id,
      username: row.username,
      aliases: [],
      value: row.value,
      description: row.description,
      requiredRole,
      isSubcommand: row.is_subcommand === 1,
    };
    command.aliases.push(row.alias);
    commandsById.set(key, command);
  }

  commandByUserAndAlias.clear();
  for (const command of commandsById.values()) {
    command.aliases.forEach((alias) => commandByUserAndAlias.set(cacheKey(command.twitchId, alias), command));
  }
};

const initializeRuntime = async (): Promise<void> => {
  await initializeChatCommandPermissions();
  await run('BEGIN IMMEDIATE');
  try {
    await ensureConfiguredOwner();
    await run('COMMIT');
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }
  await refreshChatCommandCache();
};

export const initializeChatCommandRuntime = (): Promise<void> => {
  initialization ||= initializeRuntime();
  return initialization;
};

export const getChatCommand = (twitchId: string, alias: string): ChatCommand | undefined => {
  const normalizedAlias = commandAlias(alias);
  return normalizedAlias
    ? commandByUserAndAlias.get(cacheKey(twitchId, normalizedAlias))
    : undefined;
};

const normalizeDefaultTargetField = (rawTargetField: string): string => {
  const targetField = normalizeChatCommandDefaultLookup(rawTargetField);
  if (
    targetField !== DEFAULT_VALUE_RESULT_FIELD
    && targetField !== DEFAULT_ARGUMENTS_FIELD
    && !/^[a-z][a-z0-9_]*$/.test(targetField)
  ) {
    throw new ChatCommandError('El campo del valor predeterminado no es válido.');
  }
  return targetField;
};

const normalizeDefaultValues = (
  values: Record<string, string | string[]>,
): Record<string, string | string[]> => {
  const entries = Object.entries(values).map(([rawField, rawValue]) => {
    const field = normalizeDefaultTargetField(rawField);
    if (field === DEFAULT_VALUE_RESULT_FIELD) {
      throw new ChatCommandError('El campo de respuesta interna está reservado.');
    }
    const normalizeValue = (value: unknown): string => {
      if (typeof value !== 'string') {
        throw new ChatCommandError('Los valores predeterminados deben ser texto.');
      }
      const sanitized = sanitizeChatMessageText(value).trim();
      const normalized = sanitizeChatCommandDefaultText(sanitized);
      if (!normalized || normalized.length > 500) {
        throw new ChatCommandError('Los valores predeterminados deben contener entre 1 y 500 caracteres.');
      }
      return normalized;
    };
    const rawValues = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (rawValues.some((value) => typeof value !== 'string')) {
      throw new ChatCommandError('Los valores predeterminados deben ser texto.');
    }
    const sanitizedInput = rawValues.map((value) => sanitizeChatMessageText(value).trim());
    if (sanitizedInput.some((value) => !value)) {
      throw new ChatCommandError('Los valores predeterminados deben contener entre 1 y 500 caracteres.');
    }
    const value = Array.isArray(rawValue)
      ? sanitizedInput.map(normalizeValue)
      : normalizeValue(sanitizedInput[0]);
    if (Array.isArray(value) && value.length === 0) {
      throw new ChatCommandError('Los arrays de valores predeterminados no pueden estar vacíos.');
    }
    return [field, value] as const;
  });
  if (entries.length === 0) throw new ChatCommandError('Agregá al menos un valor predeterminado.');
  return Object.fromEntries(entries);
};

export const addChatCommandDefaultValue = (
  twitchId: string,
  rawAlias: string,
  rawTargetField: string,
  rawLookupValue: string,
  rawValues: Record<string, string | string[]>,
): Promise<void> => withMutationLock(async () => {
  if (!initialization) throw new Error('Chat commands have not been initialized.');
  await initialization;

  const command = getChatCommand(twitchId, rawAlias);
  if (!command) throw new ChatCommandError(`No encontré el comando ${rawAlias}.`);
  const targetField = normalizeDefaultTargetField(rawTargetField);
  const endpoint = parseChatCommandEndpointValue(command.value);
  const lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
  if (!lookupValue || lookupValue.length > 500) {
    throw new ChatCommandError('La clave de búsqueda debe contener entre 1 y 500 caracteres.');
  }
  let values: Record<string, string | string[]>;
  if (targetField === DEFAULT_VALUE_RESULT_FIELD) {
    const result = rawValues[DEFAULT_VALUE_RESULT_FIELD];
    if (typeof result !== 'string') {
      throw new ChatCommandError('Los comandos de un solo parámetro requieren un único valor de respuesta.');
    }
    const normalizedResult = sanitizeChatCommandDefaultText(result);
    if (!normalizedResult || normalizedResult.length > 500) {
      throw new ChatCommandError('La respuesta predeterminada debe contener entre 1 y 500 caracteres.');
    }
    values = { [DEFAULT_VALUE_RESULT_FIELD]: normalizedResult };
  } else if (targetField === DEFAULT_ARGUMENTS_FIELD) {
    if (!endpoint || lookupValue !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP) {
      throw new ChatCommandError('Los valores VOID_ARGUMENTS requieren un comando endpoint.');
    }
    const optionalArguments = new Set((endpoint.optionalArguments || []).map((name) => name.toLowerCase()));
    const requiredArguments = getChatCommandEndpointPositionalArgumentNames(endpoint)
      .filter((name) => !optionalArguments.has(name));
    const normalizedValues = normalizeDefaultValues(rawValues);
    if (
      requiredArguments.length === 0
      || requiredArguments.length !== Object.keys(normalizedValues).length
      || requiredArguments.some((name) => (
        typeof normalizedValues[name] !== 'string'
      ))
    ) {
      throw new ChatCommandError('VOID_ARGUMENTS debe incluir un valor para cada argumento obligatorio, en el orden del endpoint.');
    }
    values = Object.fromEntries(requiredArguments.map((name) => [name, normalizedValues[name]]));
  } else {
    values = normalizeDefaultValues(rawValues);
  }

  await run(`
    INSERT INTO chat_command_default_value
      (chat_command_value_id, lookup_value, target_field, values_json)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(chat_command_value_id, lookup_value, target_field)
    DO UPDATE SET values_json = excluded.values_json
  `, [command.id, lookupValue, targetField, JSON.stringify(values)]);
});

export const getChatCommandDefaultValues = async (
  commandValueId: number,
  rawLookupValue: string,
): Promise<ChatCommandDefaultValues | undefined> => {
  if (!initialization) throw new Error('Chat commands have not been initialized.');
  await initialization;

  const lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
  if (!lookupValue) return undefined;
  const rows = await all<{ target_field: string; values_json: string }>(`
    SELECT target_field, values_json
    FROM chat_command_default_value
    WHERE chat_command_value_id = ? AND lookup_value = ?
    ORDER BY target_field
  `, [commandValueId, lookupValue]);
  if (rows.length === 0) return undefined;

  const defaults: ChatCommandDefaultValues = { body: {} };
  for (const row of rows) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.values_json);
    } catch {
      throw new Error(`Chat command ${commandValueId} has invalid default-value JSON.`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Chat command ${commandValueId} has invalid default-value data.`);
    }
    const values = parsed as Record<string, unknown>;
    if (row.target_field === DEFAULT_VALUE_RESULT_FIELD) {
      const result = values[DEFAULT_VALUE_RESULT_FIELD];
      if (typeof result !== 'string') {
        throw new Error(`Chat command ${commandValueId} has an invalid default response.`);
      }
      defaults.result = result;
      continue;
    }
    if (row.target_field === DEFAULT_ARGUMENTS_FIELD) {
      defaults.arguments = {};
      for (const [field, value] of Object.entries(values)) {
        if (typeof value !== 'string') {
          throw new Error(`Chat command ${commandValueId} has an invalid argument default for "${field}".`);
        }
        defaults.arguments[field] = value;
      }
      continue;
    }
    for (const [field, value] of Object.entries(values)) {
      if (
        typeof value === 'string'
        || (Array.isArray(value) && value.every((item) => typeof item === 'string'))
      ) {
        defaults.body[field] = value;
        continue;
      }
      throw new Error(`Chat command ${commandValueId} has an invalid default for "${field}".`);
    }
  }
  return defaults;
};

export const removeChatCommandDefaultValue = (
  twitchId: string,
  rawAlias: string,
  rawTargetField?: string,
  rawLookupValue?: string,
): Promise<number> => withMutationLock(async () => {
  if (!initialization) throw new Error('Chat commands have not been initialized.');
  await initialization;

  const command = getChatCommand(twitchId, rawAlias);
  if (!command) throw new ChatCommandError(`No encontré el comando ${rawAlias}.`);
  const conditions = ['chat_command_value_id = ?'];
  const params: unknown[] = [command.id];
  if (rawTargetField) {
    conditions.push('target_field = ?');
    params.push(normalizeDefaultTargetField(rawTargetField));
  }
  if (rawLookupValue !== undefined) {
    const lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
    if (!lookupValue) throw new ChatCommandError('La clave de búsqueda no es válida.');
    conditions.push('lookup_value = ?');
    params.push(lookupValue);
  }
  const result = await run(
    `DELETE FROM chat_command_default_value WHERE ${conditions.join(' AND ')}`,
    params,
  );
  return result.changes;
});

export const getChatCommandAliases = (twitchId: string, viewerRole?: UserRole): string[] => (
  [...new Set(
    [...new Map(
      [...commandByUserAndAlias.values()]
        .filter((command) => (
          command.twitchId === twitchId
          && !command.isSubcommand
          && (!viewerRole || getAllowedViewerRoles(command.requiredRole).has(viewerRole))
        ))
        .map((command) => [command.id, command]),
    ).values()]
      .flatMap((command) => command.aliases),
  )].map((alias) => `!${alias}`)
);

export const getChatCommands = (twitchId: string): ChatCommand[] => (
  [...new Map(
    [...commandByUserAndAlias.values()]
      .filter((command) => command.twitchId === twitchId && !command.isSubcommand)
      .map((command) => [command.id, command]),
  ).values()]
);

const withMutationLock = <T>(operation: () => Promise<T>): Promise<T> => {
  const result = mutationQueue.then(operation);
  mutationQueue = result.then(() => undefined, () => undefined);
  return result;
};

export const addChatCommand = (
  twitchId: string,
  username: string,
  rawAliases: string[],
  value: string | ChatCommandEndpoint,
  description = '',
  requiredRole: UserRole = UserRole.BASIC,
  isSubcommand = false,
): Promise<ChatCommand> => withMutationLock(async () => {
  if (!initialization) throw new Error('Chat commands have not been initialized.');
  await initialization;

  const aliases = rawAliases.map(normalizeAlias);
  const normalizedUsername = normalizeTwitchUsername(username);
  if (!normalizedUsername) throw new ChatCommandError('El nombre de usuario de Twitch no es válido.');
  if (!isCommandPermissionRole(requiredRole)) {
    throw new ChatCommandError('El permiso de ejecución no es válido.');
  }
  const requiredRoleId = getCommandPermissionRoleId(requiredRole);
  if (typeof isSubcommand !== 'boolean') {
    throw new ChatCommandError('La marca de subcomando no es válida.');
  }
  const endpoint = typeof value === 'string' ? parseChatCommandEndpointValue(value) : value;
  if (endpoint) validateChatCommandEndpoint(endpoint);
  let textDefinition: ChatCommandText | undefined;
  try {
    textDefinition = !endpoint && typeof value === 'string' ? parseChatCommandTextValue(value) : undefined;
  } catch (error) {
    throw new ChatCommandError(error instanceof Error ? error.message : 'Definición de comando inválida.');
  }
  const normalizedValue = endpoint
    ? JSON.stringify(endpoint)
    : textDefinition
      ? JSON.stringify({ ...textDefinition, response: sanitizeChatMessageText(textDefinition.response).trim() })
      : typeof value === 'string' ? sanitizeChatMessageText(value).trim() : '';
  const normalizedDescription = sanitizeChatMessageText(description).replace(/\s+/g, ' ').trim();
  if (aliases.length === 0 || new Set(aliases).size !== aliases.length) {
    throw new ChatCommandError('Proporcioná alias de comando únicos.');
  }
  if (!normalizedValue) throw new ChatCommandError('El texto de respuesta no puede estar vacío.');

  const reservedAlias = aliases.find((alias) => reservedAliases.has(alias));
  if (reservedAlias) throw new ChatCommandError(`${reservedAlias} está reservado para un comando integrado.`);

  const existingAlias = aliases.find((alias) => commandByUserAndAlias.has(cacheKey(twitchId, alias)));
  if (existingAlias) throw new ChatCommandError(`${existingAlias} ya pertenece a un comando.`);

  await run('BEGIN IMMEDIATE');
  let command: ChatCommand;
  try {
    const userId = await ensureUser(twitchId, normalizedUsername);
    for (const alias of aliases) {
      await run(
        'DELETE FROM chat_command_alias_exclusion WHERE user_id = ? AND alias = ?',
        [userId, alias],
      );
    }
    const { lastID } = await run(
      `INSERT INTO chat_command_value
        (value, description, required_role, required_role_id, is_subcommand)
      VALUES (?, ?, ?, ?, ?)`,
      [normalizedValue, normalizedDescription, requiredRole.toLowerCase(), requiredRoleId, Number(isSubcommand)],
    );
    for (const alias of aliases) {
      await run(
        'INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (?, ?, ?)',
        [userId, alias, lastID],
      );
    }
    await run('COMMIT');
    command = {
      id: lastID,
      userId,
      twitchId,
      username: normalizedUsername,
      aliases,
      value: normalizedValue,
      description: normalizedDescription,
      requiredRole,
      isSubcommand,
    };
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }

  aliases.forEach((alias) => commandByUserAndAlias.set(cacheKey(twitchId, alias), command));
  return command;
});

export const updateChatCommandDescription = (
  twitchId: string,
  rawAlias: string,
  description: string,
): Promise<ChatCommand> => withMutationLock(async () => {
  if (!initialization) throw new Error('Chat commands have not been initialized.');
  await initialization;

  const command = getChatCommand(twitchId, rawAlias);
  if (!command) throw new ChatCommandError(`No encontré el comando ${rawAlias}.`);
  const normalizedDescription = sanitizeChatMessageText(description).replace(/\s+/g, ' ').trim();
  if (!normalizedDescription) throw new ChatCommandError('La descripción no puede estar vacía.');

  await run('UPDATE chat_command_value SET description = ? WHERE id = ?', [
    normalizedDescription,
    command.id,
  ]);
  command.description = normalizedDescription;
  return command;
});

export type RemoveChatCommandResult = {
  alias: string;
  valueDeleted: boolean;
};

export const removeChatCommand = (
  twitchId: string,
  rawAlias: string,
): Promise<RemoveChatCommandResult | undefined> => withMutationLock(async () => {
  if (!initialization) throw new Error('Chat commands have not been initialized.');
  await initialization;

  const alias = normalizeAlias(rawAlias);
  if (reservedAliases.has(alias)) {
    throw new ChatCommandError(`${alias} es un comando integrado y no se puede eliminar.`);
  }

  const userId = await getUserId(twitchId);
  await run('BEGIN IMMEDIATE');

  try {
    const existing = await all<{ chat_command_value_id: number }>(
      'SELECT chat_command_value_id FROM chat_command_alias WHERE user_id = ? AND alias = ?',
      [userId, alias],
    );
    if (!existing[0]) {
      await run('COMMIT');
      return undefined;
    }

    const valueId = existing[0].chat_command_value_id;
    const seededAliases = new Set(loadSeedCommands().flatMap(({ aliases }) => aliases));
    if (seededAliases.has(alias)) {
      await run(
        'INSERT OR IGNORE INTO chat_command_alias_exclusion (user_id, alias) VALUES (?, ?)',
        [userId, alias],
      );
    }

    await run(
      'DELETE FROM chat_command_alias WHERE user_id = ? AND alias = ?',
      [userId, alias],
    );
    const valueDeletion = await run(`
      DELETE FROM chat_command_value
      WHERE id = ? AND NOT EXISTS (
        SELECT 1 FROM chat_command_alias WHERE chat_command_value_id = ?
      )
    `, [valueId, valueId]);
    await run('COMMIT');

    const cachedCommand = commandByUserAndAlias.get(cacheKey(twitchId, alias));
    if (cachedCommand) {
      cachedCommand.aliases = cachedCommand.aliases.filter((cachedAlias) => cachedAlias !== alias);
      commandByUserAndAlias.delete(cacheKey(twitchId, alias));
    }

    return { alias, valueDeleted: valueDeletion.changes > 0 };
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }
});

export const getConfiguredChatCommandOwnerTwitchId = (): string => getConfiguredChatCommandOwner().twitchId;
