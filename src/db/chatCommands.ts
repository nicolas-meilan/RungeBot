import fs from 'fs';
import path from 'path';
import db from './index';
import { ensureUser as ensureTwitchUser } from './users';
import {
  BOT_MESSAGES_CONFIG,
  BROADCASTER_MESSAGES_CONFIG,
  MODS_ACTIONS_CONFIG,
  USERS_ACTIONS_CONFIG,
  VIP_ACTIONS_CONFIG,
} from '../configuration/chat';
import logger from '../utils/logger';
import { UserRole, USER_ROLE_ACCESS_CONFIG } from '../actions/userRoles';
import {
  ChatCommandEndpoint,
  parseStoredChatCommandEndpoint,
  validateChatCommandEndpoint,
} from '../services/chatCommandEndpoints';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import { GAMES } from '../configuration/games';
import { sanitizeTags, sanitizeTitle } from '../services/twitch/channel';

export const CHAT_COMMAND_DEFAULT_RESULT_FIELD = '$result';
const DEFAULT_VALUE_RESULT_FIELD = CHAT_COMMAND_DEFAULT_RESULT_FIELD;

export type ChatCommandKind = 'text' | 'endpoint';
export type ChatCommand = {
  id: number;
  userId: number;
  twitchId: string;
  username: string;
  aliases: string[];
  value: string;
  description: string;
  kind: ChatCommandKind;
  requiredRole: UserRole;
  isSubcommand: boolean;
};
export type ChatCommandDefaultValues = {
  result?: string;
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
  kind: ChatCommandKind;
  required_role: UserRole;
  is_subcommand: number;
};

type SeedCommand = {
  aliases: string[];
  value: string | ChatCommandEndpoint;
  description: string;
  kind?: ChatCommandKind;
  requiredRole?: UserRole;
  isSubcommand?: boolean;
  replaceExisting?: boolean;
};

export class ChatCommandError extends Error {}

const commandByUserAndAlias = new Map<string, ChatCommand>();
let initialization: Promise<void> | undefined;
let mutationQueue = Promise.resolve();

const reservedAliases = new Set([
  ...USERS_ACTIONS_CONFIG,
  ...VIP_ACTIONS_CONFIG,
  ...MODS_ACTIONS_CONFIG,
  ...BOT_MESSAGES_CONFIG,
  ...BROADCASTER_MESSAGES_CONFIG,
].map((alias) => alias.trim().toLowerCase().replace(/^!/, '')));

const getConfiguredOwner = () => {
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

const ensureSchema = async (): Promise<boolean> => {
  await run(`
    CREATE TABLE IF NOT EXISTS "user" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      twitch_id TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL COLLATE NOCASE UNIQUE
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_command_value (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      value TEXT NOT NULL,
      description TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'text',
      required_role TEXT NOT NULL DEFAULT 'BASIC',
      is_subcommand INTEGER NOT NULL DEFAULT 0
    )
  `);
  const commandValueColumns = await all<{ name: string }>('PRAGMA table_info(chat_command_value)');
  const isSubcommandColumnMissing = !commandValueColumns.some(({ name }) => name === 'is_subcommand');
  if (!commandValueColumns.some(({ name }) => name === 'kind')) {
    await run("ALTER TABLE chat_command_value ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'");
  }
  if (!commandValueColumns.some(({ name }) => name === 'required_role')) {
    await run("ALTER TABLE chat_command_value ADD COLUMN required_role TEXT NOT NULL DEFAULT 'BASIC'");
  }
  if (isSubcommandColumnMissing) {
    await run('ALTER TABLE chat_command_value ADD COLUMN is_subcommand INTEGER NOT NULL DEFAULT 0');
  }
  await run(`
    CREATE TABLE IF NOT EXISTS chat_command_alias (
      user_id INTEGER NOT NULL,
      alias TEXT NOT NULL,
      chat_command_value_id INTEGER NOT NULL,
      CHECK (alias = lower(alias) AND length(alias) > 0 AND alias NOT GLOB '*[^a-z0-9]*'),
      PRIMARY KEY (user_id, alias),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE,
      FOREIGN KEY (chat_command_value_id) REFERENCES chat_command_value(id) ON DELETE CASCADE
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_command_alias_exclusion (
      user_id INTEGER NOT NULL,
      alias TEXT NOT NULL,
      CHECK (alias = lower(alias) AND length(alias) > 0 AND alias NOT GLOB '*[^a-z0-9]*'),
      PRIMARY KEY (user_id, alias),
      FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE
    )
  `);
  await run(`
    CREATE TABLE IF NOT EXISTS chat_command_default_value (
      chat_command_value_id INTEGER NOT NULL,
      lookup_value TEXT NOT NULL,
      target_field TEXT NOT NULL,
      values_json TEXT NOT NULL,
      PRIMARY KEY (chat_command_value_id, lookup_value, target_field),
      FOREIGN KEY (chat_command_value_id) REFERENCES chat_command_value(id) ON DELETE CASCADE
    )
  `);
  await run('CREATE INDEX IF NOT EXISTS idx_chat_command_alias_value ON chat_command_alias(chat_command_value_id)');
  await run('CREATE INDEX IF NOT EXISTS idx_chat_command_default_lookup ON chat_command_default_value(chat_command_value_id, lookup_value)');
  return isSubcommandColumnMissing;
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
  const { twitchId, username } = getConfiguredOwner();
  await ensureUser(twitchId, username);
};

const loadSeedCommands = (): SeedCommand[] => {
  const seedPath = path.resolve(__dirname, '../../data/chat-commands.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('Chat command seed file must contain an array.');

  return parsed.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid chat command in seed file.');
    const command = entry as Partial<SeedCommand>;
    if (
      !Array.isArray(command.aliases)
      || command.aliases.some((alias) => typeof alias !== 'string')
      || (typeof command.value !== 'string' && (!command.value || typeof command.value !== 'object'))
      || typeof command.description !== 'string'
      || !command.description.trim()
    ) {
      throw new Error('Seeded chat commands require aliases, a value, and a description.');
    }
    const kind = command.kind || 'text';
    const requiredRole = command.requiredRole || UserRole.BASIC;
    const isSubcommand = command.isSubcommand || false;
    if (kind !== 'text' && kind !== 'endpoint') {
      throw new Error(`Unsupported seeded chat command kind "${kind}".`);
    }
    if (!Object.values(UserRole).includes(requiredRole)) {
      throw new Error(`Unsupported permission "${requiredRole}" in chat command seed.`);
    }
    if (typeof isSubcommand !== 'boolean') {
      throw new Error('Seeded chat command subcommand flags must be booleans.');
    }
    if (kind === 'text' && (typeof command.value !== 'string' || !command.value.trim())) {
      throw new Error('Text chat commands require a non-empty string value.');
    }
    if (kind === 'endpoint') {
      if (typeof command.value === 'string') throw new Error('Endpoint chat commands require an endpoint object.');
      validateChatCommandEndpoint(command.value);
    }

    return {
      aliases: command.aliases.map(normalizeAlias),
      value: command.value,
      description: command.description,
      kind,
      requiredRole,
      isSubcommand,
      replaceExisting: command.replaceExisting,
    };
  });
};

const isLegacyCategoryCommand = (kind: ChatCommandKind, value: string): boolean => {
  if (kind !== 'endpoint') return false;
  const endpoint = parseStoredChatCommandEndpoint(value);
  const body = endpoint.body as Record<string, unknown> | undefined;
  return endpoint.method === 'PATCH'
    && endpoint.url === 'https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}'
    && endpoint.headers.Authorization === 'Bearer {TWITCH_USER_ACCESS_TOKEN}'
    && endpoint.headers['Client-Id'] === '{TWITCH_USER_CLIENT_ID}'
    && body?.broadcaster_language === 'es'
    && body.game_id === '{game}'
    && body.title === '{title}'
    && body.tags === '{tags}'
    && endpoint.response === 'Categoría, título y tags actualizados.'
    && endpoint.error === 'No se pudo actualizar la categoría: ENDPOINT_ERROR.status';
};

const seedCommandsForOwner = async (migrateSubcommandSeeds: boolean): Promise<void> => {
  const { twitchId } = getConfiguredOwner();
  const userId = await getUserId(twitchId);
  for (const command of loadSeedCommands()) {
    const placeholders = command.aliases.map(() => '?').join(', ');
    const excludedAliases = await all<{ alias: string }>(`
      SELECT alias FROM chat_command_alias_exclusion
      WHERE user_id = ? AND alias IN (${placeholders})
    `, [userId, ...command.aliases]);
    const excluded = new Set(excludedAliases.map(({ alias }) => alias));
    const seedAliases = command.aliases.filter((alias) => !excluded.has(alias));
    if (seedAliases.length === 0) continue;

    const seedPlaceholders = seedAliases.map(() => '?').join(', ');
    const existing = await all<{
      alias: string;
      chat_command_value_id: number;
      value: string;
      kind: ChatCommandKind;
    }>(`
      SELECT aliases.alias, aliases.chat_command_value_id, values_table.value, values_table.kind
      FROM chat_command_alias AS aliases
      JOIN chat_command_value AS values_table
        ON values_table.id = aliases.chat_command_value_id
      WHERE aliases.user_id = ? AND aliases.alias IN (${seedPlaceholders})
    `, [userId, ...seedAliases]);

    if (existing.length === 0) {
      const value = typeof command.value === 'string' ? command.value : JSON.stringify(command.value);
      const { lastID } = await run(
        'INSERT INTO chat_command_value (value, description, kind, required_role, is_subcommand) VALUES (?, ?, ?, ?, ?)',
        [value, command.description, command.kind, command.requiredRole, Number(command.isSubcommand)],
      );
      for (const alias of seedAliases) {
        await run(
          'INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (?, ?, ?)',
          [userId, alias, lastID],
        );
      }
      continue;
    }

    const valueIds = new Set(existing.map(({ chat_command_value_id }) => chat_command_value_id));
    if (valueIds.size !== 1) {
      logger.warn(`Skipping conflicting seeded command aliases: ${command.aliases.join(', ')}`);
      continue;
    }

    const valueId = existing[0].chat_command_value_id;
    if (
      migrateSubcommandSeeds
      && command.replaceExisting
      && existing.every(({ kind, value }) => isLegacyCategoryCommand(kind, value))
    ) {
      const value = typeof command.value === 'string' ? command.value : JSON.stringify(command.value);
      await run(`
        UPDATE chat_command_value
        SET value = ?, description = ?, kind = ?, required_role = ?, is_subcommand = ?
        WHERE id = ?
      `, [
        value,
        command.description,
        command.kind,
        command.requiredRole,
        Number(command.isSubcommand),
        valueId,
      ]);
    }
    for (const alias of seedAliases) {
      if (!existing.some((entry) => entry.alias === alias)) {
        await run(
          'INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (?, ?, ?)',
          [userId, alias, valueId],
        );
      }
    }
  }
};

const normalizeDefaultText = (value: string): string => sanitizeChatMessageText(value)
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

const seedDefaultValuesForOwner = async (): Promise<void> => {
  const { twitchId } = getConfiguredOwner();
  const userId = await getUserId(twitchId);
  const aliases = await all<{ alias: string; chat_command_value_id: number }>(`
    SELECT alias, chat_command_value_id
    FROM chat_command_alias
    WHERE user_id = ? AND alias IN ('categoria', 'game', 'gameid')
  `, [userId]);
  const commandValueIds = new Map(aliases.map(({ alias, chat_command_value_id }) => [alias, chat_command_value_id]));
  const categoryCommandId = commandValueIds.get('categoria') || commandValueIds.get('game');
  const gameIdCommandId = commandValueIds.get('gameid');
  if (!categoryCommandId && !gameIdCommandId) return;

  for (const [gameKey, game] of Object.entries(GAMES)) {
    const lookupValues = new Set([normalizeDefaultText(gameKey), normalizeDefaultText(game.title)]);
    const categoryValues = {
      game_id: normalizeDefaultText(game.gameId),
      title: normalizeDefaultText(sanitizeTitle(game.title)),
      tags: sanitizeTags(game.tags).map(normalizeDefaultText),
    };
    for (const lookupValue of lookupValues) {
      if (!lookupValue) continue;
      if (categoryCommandId) {
        await run(`
          INSERT OR IGNORE INTO chat_command_default_value
            (chat_command_value_id, lookup_value, target_field, values_json)
          VALUES (?, ?, 'game_id', ?)
        `, [categoryCommandId, lookupValue, JSON.stringify(categoryValues)]);
      }
      if (gameIdCommandId) {
        await run(`
          INSERT OR IGNORE INTO chat_command_default_value
            (chat_command_value_id, lookup_value, target_field, values_json)
          VALUES (?, ?, ?, ?)
        `, [
          gameIdCommandId,
          lookupValue,
          DEFAULT_VALUE_RESULT_FIELD,
          JSON.stringify({ [DEFAULT_VALUE_RESULT_FIELD]: normalizeDefaultText(game.gameId) }),
        ]);
      }
    }
  }
};

const refreshCommandCache = async (): Promise<void> => {
  const rows = await all<AliasRow>(`
    SELECT aliases.user_id, users.twitch_id, users.username, aliases.alias,
      aliases.chat_command_value_id AS command_value_id,
      values_table.value, values_table.description, values_table.kind,
      values_table.required_role, values_table.is_subcommand
    FROM chat_command_alias AS aliases
    JOIN chat_command_value AS values_table
      ON values_table.id = aliases.chat_command_value_id
    JOIN "user" AS users ON users.id = aliases.user_id
    ORDER BY aliases.alias
  `);
  const commandsById = new Map<string, ChatCommand>();

  for (const row of rows) {
    if (
      (row.kind !== 'text' && row.kind !== 'endpoint')
      || !Object.values(UserRole).includes(row.required_role)
      || (row.is_subcommand !== 0 && row.is_subcommand !== 1)
    ) {
      throw new Error(`Chat command ${row.command_value_id} has invalid type or permission metadata.`);
    }
    if (row.kind === 'endpoint') parseStoredChatCommandEndpoint(row.value);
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
      kind: row.kind,
      requiredRole: row.required_role,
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

const initialize = async (): Promise<void> => {
  await run('BEGIN IMMEDIATE');
  try {
    const migrateSubcommandSeeds = await ensureSchema();
    await ensureConfiguredOwner();
    await seedCommandsForOwner(migrateSubcommandSeeds);
    await seedDefaultValuesForOwner();
    await run('COMMIT');
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }
  await refreshCommandCache();
};

export const initializeChatCommands = (): Promise<void> => {
  initialization ||= initialize();
  return initialization;
};

export const getChatCommand = (twitchId: string, alias: string): ChatCommand | undefined => {
  const normalizedAlias = commandAlias(alias);
  return normalizedAlias
    ? commandByUserAndAlias.get(cacheKey(twitchId, normalizedAlias))
    : undefined;
};

const normalizeDefaultTargetField = (rawTargetField: string): string => {
  const targetField = normalizeDefaultText(rawTargetField);
  if (targetField !== DEFAULT_VALUE_RESULT_FIELD && !/^[a-z][a-z0-9_]*$/.test(targetField)) {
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
    const normalizeValue = (value: string, field: string): string => {
      if (typeof value !== 'string') {
        throw new ChatCommandError('Los valores predeterminados deben ser texto.');
      }
      const sanitized = field === 'title' ? sanitizeTitle(value) : normalizeDefaultText(value);
      const normalized = normalizeDefaultText(sanitized);
      if (!normalized || normalized.length > 500) {
        throw new ChatCommandError('Los valores predeterminados deben contener entre 1 y 500 caracteres.');
      }
      if (field === 'game_id' && !/^\d{1,20}$/.test(normalized)) {
        throw new ChatCommandError('El valor predeterminado para "game_id" debe ser un ID de categoría de Twitch.');
      }
      return normalized;
    };
    let value: string | string[];
    if (field === 'tags') {
      const tags = sanitizeTags(Array.isArray(rawValue) ? rawValue : [rawValue]);
      value = tags.map((tag) => normalizeValue(tag, field));
    } else if (Array.isArray(rawValue)) {
      value = rawValue.map((item) => normalizeValue(item, field));
    } else {
      value = normalizeValue(rawValue, field);
    }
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
  const lookupValue = normalizeDefaultText(rawLookupValue);
  if (!lookupValue || lookupValue.length > 500) {
    throw new ChatCommandError('La clave de búsqueda debe contener entre 1 y 500 caracteres.');
  }
  let values: Record<string, string | string[]>;
  if (targetField === DEFAULT_VALUE_RESULT_FIELD) {
    const result = rawValues[DEFAULT_VALUE_RESULT_FIELD];
    if (typeof result !== 'string') {
      throw new ChatCommandError('Los comandos de un solo parámetro requieren un único valor de respuesta.');
    }
    const normalizedResult = normalizeDefaultText(result);
    if (!normalizedResult || normalizedResult.length > 500) {
      throw new ChatCommandError('La respuesta predeterminada debe contener entre 1 y 500 caracteres.');
    }
    values = { [DEFAULT_VALUE_RESULT_FIELD]: normalizedResult };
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

  const lookupValue = normalizeDefaultText(rawLookupValue);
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
    const lookupValue = normalizeDefaultText(rawLookupValue);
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
          && (!viewerRole || USER_ROLE_ACCESS_CONFIG[command.requiredRole].includes(viewerRole))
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
  description: string,
  kind: ChatCommandKind = 'text',
  requiredRole: UserRole = UserRole.BASIC,
  isSubcommand = false,
): Promise<ChatCommand> => withMutationLock(async () => {
  if (!initialization) throw new Error('Chat commands have not been initialized.');
  await initialization;

  const aliases = rawAliases.map(normalizeAlias);
  const normalizedUsername = normalizeTwitchUsername(username);
  if (!normalizedUsername) throw new ChatCommandError('El nombre de usuario de Twitch no es válido.');
  if (kind !== 'text' && kind !== 'endpoint') {
    throw new ChatCommandError('El tipo de comando no es válido.');
  }
  if (!Object.values(UserRole).includes(requiredRole)) {
    throw new ChatCommandError('El permiso de ejecución no es válido.');
  }
  if (typeof isSubcommand !== 'boolean') {
    throw new ChatCommandError('La marca de subcomando no es válida.');
  }
  if (kind === 'endpoint') {
    if (typeof value === 'string') throw new ChatCommandError('La definición del endpoint no es válida.');
    validateChatCommandEndpoint(value);
  } else if (typeof value !== 'string') {
    throw new ChatCommandError('La respuesta de texto no es válida.');
  }
  const normalizedValue = typeof value === 'string'
    ? sanitizeChatMessageText(value).trim()
    : JSON.stringify(value);
  const normalizedDescription = sanitizeChatMessageText(description).replace(/\s+/g, ' ').trim();
  if (aliases.length === 0 || new Set(aliases).size !== aliases.length) {
    throw new ChatCommandError('Proporcioná alias de comando únicos.');
  }
  if (!normalizedValue) throw new ChatCommandError('El texto de respuesta no puede estar vacío.');
  if (!normalizedDescription) throw new ChatCommandError('La descripción no puede estar vacía.');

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
      'INSERT INTO chat_command_value (value, description, kind, required_role, is_subcommand) VALUES (?, ?, ?, ?, ?)',
      [normalizedValue, normalizedDescription, kind, requiredRole, Number(isSubcommand)],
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
      kind,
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

export const getConfiguredChatCommandOwnerTwitchId = (): string => getConfiguredOwner().twitchId;
