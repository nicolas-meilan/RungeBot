import { UserRole } from '../actions/userRoles';
import { ChatEventSourceType, normalizeChatEventKey } from '../configuration/chatEvents';
import {
  ChatCommandDefinition,
  getChatCommandPositionalArgumentNames,
  parseChatCommandDefinition,
  validateChatCommandDefinition,
} from '../services/chatCommandExecutor';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import {
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
  isBuiltinChatCommandAlias,
  normalizeChatCommandDefaultLookup,
  sanitizeChatCommandDefaultText,
} from './chatCommands';
import type { CommandPermissionRepository } from './commandPermissions';
import { CHAT_LIST_TIMESTAMP_FIELD, normalizeChatListItem, normalizeChatListName } from './chatLists';
import { ChannelSettings, DEFAULT_CHANNEL_SETTINGS } from './channelSettings';
import { createOverlayToken } from './channels';
import { normalizeChatTimerName, parseChatTimerMinutes, validateChatTimerTexts } from './chatTimers';
import { sql, type Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

type DefaultValues = Record<string, string | string[]>;

export type ExportedCommandDefault = {
  targetField: string;
  lookupValues: string[];
  values: DefaultValues;
};

export type ExportedCommand = {
  aliases: string[];
  description: string;
  requiredRole?: UserRole;
  isSubcommand?: boolean;
  definition: ChatCommandDefinition;
  defaults?: ExportedCommandDefault[];
};

export type ExportedEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
};

export type ExportedTimer = {
  name: string;
  intervalMinutes: number;
  action: string;
  description: string;
};

export type ExportedList = {
  name: string;
  isAvailable: boolean;
  expireAfterMinutes?: number;
  onExpire?: string;
  items: Record<string, unknown>[];
};

const MAX_LIST_EXPIRATION_MINUTES = 366 * 24 * 60;

/**
 * Everything a broadcaster configured: users, permission roles, tokens, and VIPs are not included.
 * Settings are optional in a file; a forced import without them restores the defaults.
 */
export type ExportedData = {
  settings?: ChannelSettings;
  commands: ExportedCommand[];
  events: ExportedEvent[];
  timers: ExportedTimer[];
  lists: ExportedList[];
};

export type ImportSummary = Record<keyof ExportedData, { added: number; skipped: number }>;

/** Export and import of a broadcaster's channel data. */
export interface DataTransfer {
  parseExportedData: (raw: unknown) => ExportedData;
  exportUserData: (userId: number) => Promise<ExportedData>;
  importUserData: (userId: number, data: ExportedData, force: boolean) => Promise<ImportSummary>;
}

export const createDataTransfer = (db: Database, { permissions }: { permissions: CommandPermissionRepository }): DataTransfer => {
  const { kysely } = db;

  const isRecord = (value: unknown): value is Record<string, unknown> => (
    !!value && typeof value === 'object' && !Array.isArray(value)
  );

  const asArray = (value: unknown, section: string): unknown[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) throw new Error(`"${section}" must be an array.`);
    return value;
  };

  const normalizeAlias = (rawAlias: unknown): string => {
    const alias = typeof rawAlias === 'string' ? rawAlias.trim().toLowerCase().replace(/^!/, '') : '';
    if (!/^[a-z0-9]+$/.test(alias)) throw new Error(`Invalid command alias "${String(rawAlias)}".`);
    if (isBuiltinChatCommandAlias(alias)) throw new Error(`!${alias} is a built-in command.`);
    return alias;
  };

  const normalizeDefaultValue = (value: unknown): string => {
    if (typeof value !== 'string') throw new Error('Default values must be strings.');
    const normalized = sanitizeChatCommandDefaultText(value);
    if (!normalized || normalized.length > 500) {
      throw new Error('Default values must contain between 1 and 500 characters.');
    }
    return normalized;
  };

  const parseCommandDefault = (
    entry: unknown,
    definition: ChatCommandDefinition,
  ): ExportedCommandDefault => {
    if (!isRecord(entry)) throw new Error('Invalid default value.');
    const rawLookupValues = entry.lookupValues;
    if (
      typeof entry.targetField !== 'string'
      || !Array.isArray(rawLookupValues)
      || rawLookupValues.length === 0
      || rawLookupValues.some((lookup) => typeof lookup !== 'string' || !lookup.trim())
      || !isRecord(entry.values)
    ) {
      throw new Error('Default values require targetField, lookupValues, and values.');
    }

    const targetField = entry.targetField.trim().toLowerCase();
    if (
      targetField !== CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD
      && targetField !== CHAT_COMMAND_DEFAULT_RESULT_FIELD
      && !/^[a-z][a-z0-9_]*$/.test(targetField)
    ) {
      throw new Error(`Invalid default target field "${entry.targetField}".`);
    }
    const lookupValues = [...new Set((rawLookupValues as string[]).map(normalizeChatCommandDefaultLookup))];
    if (lookupValues.some((lookup) => !lookup)) throw new Error('Invalid default lookup value.');

    const values: DefaultValues = {};
    for (const [rawName, rawValue] of Object.entries(entry.values)) {
      const name = rawName.trim().toLowerCase();
      if ((name !== CHAT_COMMAND_DEFAULT_RESULT_FIELD && !/^[a-z][a-z0-9_]*$/.test(name)) || name in values) {
        throw new Error(`Invalid default field "${rawName}".`);
      }
      values[name] = Array.isArray(rawValue) ? rawValue.map(normalizeDefaultValue) : normalizeDefaultValue(rawValue);
    }

    if (targetField === CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD) {
      const requiredArguments = getChatCommandPositionalArgumentNames(definition);
      if (
        lookupValues.length !== 1
        || lookupValues[0] !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP
        || Object.keys(values).length !== requiredArguments.length
        || requiredArguments.some((name) => !(name in values) || Array.isArray(values[name]))
      ) {
        throw new Error('Argument defaults must use VOID_ARGUMENTS and provide each required argument.');
      }
    } else if (targetField === CHAT_COMMAND_DEFAULT_RESULT_FIELD) {
      if (Object.keys(values).length !== 1 || typeof values[CHAT_COMMAND_DEFAULT_RESULT_FIELD] !== 'string') {
        throw new Error('Result defaults require one string result value.');
      }
    }

    return { targetField, lookupValues, values };
  };

  const parseCommand = (entry: unknown, seenAliases: Set<string>): ExportedCommand => {
    if (!isRecord(entry) || !Array.isArray(entry.aliases) || entry.aliases.length === 0) {
      throw new Error('Commands require an aliases array.');
    }
    const aliases = entry.aliases.map(normalizeAlias);
    const label = `!${aliases[0]}`;
    try {
      for (const alias of aliases) {
        if (seenAliases.has(alias)) throw new Error(`!${alias} is repeated.`);
        seenAliases.add(alias);
      }
      if (entry.description !== undefined && typeof entry.description !== 'string') {
        throw new Error('description must be text.');
      }
      const requiredRole = permissions.parseCommandPermissionRole(String(entry.requiredRole ?? UserRole.BASIC));
      if (!requiredRole) throw new Error(`Unknown permission "${String(entry.requiredRole)}".`);
      if (entry.isSubcommand !== undefined && typeof entry.isSubcommand !== 'boolean') {
        throw new Error('isSubcommand must be a boolean.');
      }
      const rawDefinition = entry.definition as ChatCommandDefinition;
      validateChatCommandDefinition(rawDefinition);
      const definition = { ...rawDefinition, response: sanitizeChatMessageText(rawDefinition.response).trim() };
      const defaults = asArray(entry.defaults, 'defaults').map((value) => parseCommandDefault(value, definition));

      return {
        aliases,
        description: sanitizeChatMessageText(entry.description || '').replace(/\s+/g, ' ').trim(),
        requiredRole,
        isSubcommand: entry.isSubcommand === true,
        definition,
        defaults,
      };
    } catch (error) {
      throw new Error(`Command ${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const parseEvent = (entry: unknown, seen: Set<string>): ExportedEvent => {
    if (
      !isRecord(entry)
      || (entry.sourceType !== 'eventsub' && entry.sourceType !== 'powerup')
      || typeof entry.eventKey !== 'string'
      || typeof entry.action !== 'string'
      || (entry.description !== undefined && typeof entry.description !== 'string')
    ) {
      throw new Error('Events require sourceType (eventsub or powerup), eventKey, and action.');
    }
    const eventKey = normalizeChatEventKey(sanitizeChatMessageText(entry.eventKey));
    const action = sanitizeChatMessageText(entry.action).trim();
    const description = sanitizeChatMessageText(entry.description || '').trim();
    if (!eventKey || eventKey.length > 120 || !action || action.length > 4_000 || description.length > 500) {
      throw new Error(`Event "${entry.eventKey}" exceeds the allowed lengths.`);
    }
    const key = `${entry.sourceType}:${eventKey}`;
    if (seen.has(key)) throw new Error(`Event "${eventKey}" is repeated.`);
    seen.add(key);
    return { sourceType: entry.sourceType, eventKey, action, description };
  };

  const parseTimer = (entry: unknown, seen: Set<string>): ExportedTimer => {
    if (
      !isRecord(entry)
      || typeof entry.name !== 'string'
      || typeof entry.intervalMinutes !== 'number'
      || typeof entry.action !== 'string'
      || (entry.description !== undefined && typeof entry.description !== 'string')
    ) {
      throw new Error('Timers require name, intervalMinutes, and action.');
    }
    const name = normalizeChatTimerName(entry.name);
    const intervalMinutes = parseChatTimerMinutes(entry.intervalMinutes);
    const action = sanitizeChatMessageText(entry.action).trim();
    const description = sanitizeChatMessageText(entry.description || '').trim();
    validateChatTimerTexts(action, description);
    if (seen.has(name)) throw new Error(`Timer "${name}" is repeated.`);
    seen.add(name);
    return { name, intervalMinutes, action, description };
  };

  const parseList = (entry: unknown, seen: Set<string>): ExportedList => {
    if (!isRecord(entry) || typeof entry.name !== 'string' || !Array.isArray(entry.items)) {
      throw new Error('Lists require a name and an items array.');
    }
    const name = normalizeChatListName(entry.name);
    if (!name || name.length > 100 || ['__proto__', 'prototype', 'constructor'].includes(name)) {
      throw new Error(`Invalid list name "${entry.name}".`);
    }
    if (seen.has(name)) throw new Error(`List "${name}" is repeated.`);
    seen.add(name);
    if (entry.isAvailable !== undefined && typeof entry.isAvailable !== 'boolean') {
      throw new Error(`isAvailable of list "${name}" must be a boolean.`);
    }
    const { expireAfterMinutes, onExpire } = entry;
    if (expireAfterMinutes !== undefined && (
      typeof expireAfterMinutes !== 'number'
      || !Number.isInteger(expireAfterMinutes)
      || expireAfterMinutes < 1
      || expireAfterMinutes > MAX_LIST_EXPIRATION_MINUTES
    )) {
      throw new Error(`expireAfterMinutes of list "${name}" must be a whole number between 1 and ${MAX_LIST_EXPIRATION_MINUTES}.`);
    }
    if (onExpire !== undefined) {
      if (typeof onExpire !== 'string' || !onExpire.trim() || onExpire.length > 4_000) {
        throw new Error(`onExpire of list "${name}" must be text of up to 4000 characters.`);
      }
      if (expireAfterMinutes === undefined) throw new Error(`onExpire of list "${name}" requires expireAfterMinutes.`);
    }
    const keys = new Set<string>();
    const items = entry.items.map((item) => {
      const { [CHAT_LIST_TIMESTAMP_FIELD]: timestamp, ...fields }: Record<string, unknown> = isRecord(item) ? item : {};
      if (timestamp !== undefined && (typeof timestamp !== 'number' || !Number.isSafeInteger(timestamp) || timestamp < 0)) {
        throw new Error(`The ${CHAT_LIST_TIMESTAMP_FIELD} of the items of list "${name}" must be milliseconds since 1970.`);
      }
      const normalized = normalizeChatListItem(isRecord(item) ? fields : item);
      const key = String(normalized.key);
      if (keys.has(key)) throw new Error(`Key "${key}" is repeated in list "${name}".`);
      keys.add(key);
      return timestamp === undefined ? normalized : { ...normalized, [CHAT_LIST_TIMESTAMP_FIELD]: timestamp };
    });
    return {
      name,
      isAvailable: entry.isAvailable !== false,
      ...(expireAfterMinutes === undefined ? {} : { expireAfterMinutes }),
      ...(onExpire === undefined ? {} : { onExpire: onExpire.trim() }),
      items,
    };
  };

  const parseSettings = (value: unknown): ChannelSettings | undefined => {
    if (value === undefined) return undefined;
    if (!isRecord(value)) throw new Error('"settings" must be an object.');
    const unknownSetting = Object.keys(value).find((key) => !(key in DEFAULT_CHANNEL_SETTINGS));
    if (unknownSetting) throw new Error(`Unknown setting "${unknownSetting}".`);
    if (value.allowModAdminCommands !== undefined && typeof value.allowModAdminCommands !== 'boolean') {
      throw new Error('allowModAdminCommands must be a boolean.');
    }
    return { ...DEFAULT_CHANNEL_SETTINGS, ...value } as ChannelSettings;
  };

  /** Validates a whole export file before anything is written. */
  const parseExportedData = (raw: unknown): ExportedData => {
    if (!isRecord(raw)) throw new Error('The file must contain a JSON object.');
    const unknownSection = Object.keys(raw).find((key) => !['settings', 'commands', 'events', 'timers', 'lists'].includes(key));
    if (unknownSection) throw new Error(`Unknown section "${unknownSection}".`);

    const seenAliases = new Set<string>();
    const seenEvents = new Set<string>();
    const seenTimers = new Set<string>();
    const seenLists = new Set<string>();
    return {
      settings: parseSettings(raw.settings),
      commands: asArray(raw.commands, 'commands').map((entry) => parseCommand(entry, seenAliases)),
      events: asArray(raw.events, 'events').map((entry) => parseEvent(entry, seenEvents)),
      timers: asArray(raw.timers, 'timers').map((entry) => parseTimer(entry, seenTimers)),
      lists: asArray(raw.lists, 'lists').map((entry) => parseList(entry, seenLists)),
    };
  };

  const exportCommands = async (userId: number): Promise<ExportedCommand[]> => {
    const rows = await kysely.selectFrom('chat_command_alias as aliases')
      .innerJoin('chat_command_value as command_values', 'command_values.id', 'aliases.chat_command_value_id')
      .innerJoin('chat_permission_role as roles', 'roles.id', 'command_values.required_role_id')
      .select([
        'command_values.id', 'aliases.alias', 'command_values.value', 'command_values.description',
        'roles.role_key', 'command_values.is_subcommand',
      ])
      .where('aliases.user_id', '=', userId)
      .orderBy('command_values.id')
      .orderBy(sql`aliases.rowid`)
      .execute();
    const defaultRows = await kysely.selectFrom('chat_command_default_value as defaults')
      .select(['defaults.chat_command_value_id', 'defaults.lookup_value', 'defaults.target_field', 'defaults.values_json'])
      .where('defaults.chat_command_value_id', 'in', kysely.selectFrom('chat_command_alias')
        .select('chat_command_value_id')
        .where('user_id', '=', userId))
      .orderBy(sql`defaults.rowid`)
      .execute();

    // Lookup keys that share a field and values are grouped into one entry.
    const defaultsByCommand = new Map<number, Map<string, ExportedCommandDefault>>();
    for (const row of defaultRows) {
      const groups = defaultsByCommand.get(row.chat_command_value_id) || new Map<string, ExportedCommandDefault>();
      const groupKey = `${row.target_field}\n${row.values_json}`;
      const group = groups.get(groupKey) || {
        targetField: row.target_field,
        lookupValues: [],
        values: JSON.parse(row.values_json) as DefaultValues,
      };
      group.lookupValues.push(row.lookup_value);
      groups.set(groupKey, group);
      defaultsByCommand.set(row.chat_command_value_id, groups);
    }

    const commands = new Map<number, ExportedCommand>();
    for (const row of rows) {
      const existing = commands.get(row.id);
      if (existing) {
        existing.aliases.push(`!${row.alias}`);
        continue;
      }
      const requiredRole = permissions.parseCommandPermissionRole(row.role_key);
      if (!requiredRole) throw new Error(`Command !${row.alias} has an unknown permission "${row.role_key}".`);
      const defaults = [...(defaultsByCommand.get(row.id)?.values() || [])];
      commands.set(row.id, {
        aliases: [`!${row.alias}`],
        description: row.description,
        ...(requiredRole !== UserRole.BASIC ? { requiredRole } : {}),
        ...(row.is_subcommand === 1 ? { isSubcommand: true } : {}),
        definition: parseChatCommandDefinition(row.value),
        ...(defaults.length > 0 ? { defaults } : {}),
      });
    }
    return [...commands.values()];
  };

  const exportUserData = async (userId: number): Promise<ExportedData> => {
    const settingsRow = await kysely.selectFrom('chat_channel_settings')
      .select('allow_mod_admin_commands')
      .where('user_id', '=', userId)
      .executeTakeFirst();
    const eventRows = await kysely.selectFrom('chat_event')
      .select(['source_type', 'event_key', 'action', 'description'])
      .where('user_id', '=', userId)
      .orderBy(sql`rowid`)
      .execute();
    const events: ExportedEvent[] = eventRows.map((row) => ({
      sourceType: row.source_type as ChatEventSourceType,
      eventKey: row.event_key,
      action: row.action,
      description: row.description,
    }));
    const timers: ExportedTimer[] = await kysely.selectFrom('chat_timer')
      .select(['name', 'interval_minutes as intervalMinutes', 'action', 'description'])
      .where('user_id', '=', userId)
      .orderBy(sql`rowid`)
      .execute();
    const listRows = await kysely.selectFrom('chat_list')
      .select(['id', 'name', 'is_available', 'expire_after_minutes', 'on_expire_action'])
      .where('user_id', '=', userId)
      .orderBy('id')
      .execute();
    const lists: ExportedList[] = [];
    for (const list of listRows) {
      const items = await kysely.selectFrom('chat_list_item')
        .select(['data_json', 'created_at'])
        .where('list_id', '=', list.id)
        .orderBy('position')
        .execute();
      lists.push({
        name: list.name,
        isAvailable: list.is_available === 1,
        ...(list.expire_after_minutes === null ? {} : { expireAfterMinutes: list.expire_after_minutes }),
        ...(list.on_expire_action === null ? {} : { onExpire: list.on_expire_action }),
        items: items.map(({ data_json, created_at }) => ({
          ...(JSON.parse(data_json) as Record<string, unknown>),
          [CHAT_LIST_TIMESTAMP_FIELD]: created_at,
        })),
      });
    }
    return {
      settings: settingsRow && settingsRow.allow_mod_admin_commands !== null
        ? { allowModAdminCommands: settingsRow.allow_mod_admin_commands === 1 }
        : DEFAULT_CHANNEL_SETTINGS,
      commands: await exportCommands(userId),
      events,
      timers,
      lists,
    };
  };

  // The channel row stays because it holds the bot and the overlay token, which exports do not include.
  // Only its settings go back to unset (NULL).
  const deleteUserData = async (trx: Kysely<Tables>, userId: number): Promise<void> => {
    await trx.updateTable('chat_channel_settings').set({ allow_mod_admin_commands: null }).where('user_id', '=', userId).execute();
    await trx.deleteFrom('chat_command_value')
      .where('id', 'in', trx.selectFrom('chat_command_alias').select('chat_command_value_id').where('user_id', '=', userId))
      .execute();
    await trx.deleteFrom('chat_event').where('user_id', '=', userId).execute();
    await trx.deleteFrom('chat_timer').where('user_id', '=', userId).execute();
    await trx.deleteFrom('chat_list').where('user_id', '=', userId).execute();
  };

  const insertDefaults = async (trx: Kysely<Tables>, valueId: number, defaults: ExportedCommandDefault[] = []): Promise<void> => {
    for (const { targetField, lookupValues, values } of defaults) {
      for (const lookupValue of lookupValues) {
        await trx.insertInto('chat_command_default_value')
          .values({ chat_command_value_id: valueId, lookup_value: lookupValue, target_field: targetField, values_json: JSON.stringify(values) })
          .onConflict((conflict) => conflict.doNothing())
          .execute();
      }
    }
  };

  const importCommands = async (trx: Kysely<Tables>, userId: number, commands: ExportedCommand[], summary: ImportSummary) => {
    for (const command of commands) {
      const existing = await trx.selectFrom('chat_command_alias')
        .select('chat_command_value_id')
        .distinct()
        .where('user_id', '=', userId)
        .where('alias', 'in', command.aliases)
        .execute();
      if (existing.length > 0) {
        // The command already exists: only the default values it is missing are added.
        if (existing.length === 1) await insertDefaults(trx, existing[0].chat_command_value_id, command.defaults);
        summary.commands.skipped += 1;
        continue;
      }

      const inserted = await trx.insertInto('chat_command_value')
        .values({
          value: JSON.stringify(command.definition),
          description: command.description,
          required_role_id: permissions.getCommandPermissionRoleId(command.requiredRole || UserRole.BASIC),
          is_subcommand: Number(command.isSubcommand === true),
        })
        .executeTakeFirstOrThrow();
      const valueId = Number(inserted.insertId);
      for (const alias of command.aliases) {
        await trx.insertInto('chat_command_alias').values({ user_id: userId, alias, chat_command_value_id: valueId }).execute();
      }
      await insertDefaults(trx, valueId, command.defaults);
      summary.commands.added += 1;
    }
  };

  const importLists = async (trx: Kysely<Tables>, userId: number, lists: ExportedList[], summary: ImportSummary) => {
    for (const list of lists) {
      const existing = await trx.selectFrom('chat_list').select('id').where('user_id', '=', userId).where('name', '=', list.name).executeTakeFirst();
      let listId: number;
      let existingKeys = new Set<string>();
      let position = 0;
      if (existing) {
        // The list already exists: only the items with a new key are appended.
        listId = existing.id;
        const items = await trx.selectFrom('chat_list_item').select(['data_json', 'position']).where('list_id', '=', listId).execute();
        existingKeys = new Set(items.map(({ data_json }) => String((JSON.parse(data_json) as { key: unknown }).key)));
        position = items.reduce((max, item) => Math.max(max, item.position + 1), 0);
        summary.lists.skipped += 1;
      } else {
        const inserted = await trx.insertInto('chat_list')
          .values({
            user_id: userId,
            name: list.name,
            created_at: Date.now(),
            is_available: Number(list.isAvailable),
            expire_after_minutes: list.expireAfterMinutes ?? null,
            on_expire_action: list.onExpire ?? null,
          })
          .executeTakeFirstOrThrow();
        listId = Number(inserted.insertId);
        summary.lists.added += 1;
      }
      for (const { [CHAT_LIST_TIMESTAMP_FIELD]: timestamp, ...item } of list.items) {
        if (existingKeys.has(String(item.key))) continue;
        await trx.insertInto('chat_list_item')
          .values({ list_id: listId, position, data_json: JSON.stringify(item), created_at: typeof timestamp === 'number' ? timestamp : Date.now() })
          .execute();
        position += 1;
      }
    }
  };

  /**
   * Imports parsed data for one user in a single transaction. Without force, existing settings, commands,
   * events, timers, lists, and list items are kept and only missing ones are added. With force,
   * the user's current data is deleted first, so the database ends up equal to the file.
   */
  const importUserData = async (
    userId: number,
    data: ExportedData,
    force: boolean,
  ): Promise<ImportSummary> => {
    const summary: ImportSummary = {
      settings: { added: 0, skipped: 0 },
      commands: { added: 0, skipped: 0 },
      events: { added: 0, skipped: 0 },
      timers: { added: 0, skipped: 0 },
      lists: { added: 0, skipped: 0 },
    };
    await db.transaction(async (trx) => {
      if (force) await deleteUserData(trx, userId);
      if (data.settings) {
        const { numInsertedOrUpdatedRows } = await trx.insertInto('chat_channel_settings')
          .values({ user_id: userId, allow_mod_admin_commands: Number(data.settings.allowModAdminCommands), overlay_token: createOverlayToken() })
          .onConflict((conflict) => conflict.column('user_id')
            .doUpdateSet((eb) => ({ allow_mod_admin_commands: eb.ref('excluded.allow_mod_admin_commands') }))
            .where('chat_channel_settings.allow_mod_admin_commands', 'is', null))
          .executeTakeFirstOrThrow();
        summary.settings[numInsertedOrUpdatedRows ? 'added' : 'skipped'] += 1;
      }
      await importCommands(trx, userId, data.commands, summary);
      for (const event of data.events) {
        const { numInsertedOrUpdatedRows } = await trx.insertInto('chat_event')
          .values({ user_id: userId, source_type: event.sourceType, event_key: event.eventKey, action: event.action, description: event.description })
          .onConflict((conflict) => conflict.doNothing())
          .executeTakeFirstOrThrow();
        summary.events[numInsertedOrUpdatedRows ? 'added' : 'skipped'] += 1;
      }
      for (const timer of data.timers) {
        const { numInsertedOrUpdatedRows } = await trx.insertInto('chat_timer')
          .values({ user_id: userId, name: timer.name, interval_minutes: timer.intervalMinutes, action: timer.action, description: timer.description })
          .onConflict((conflict) => conflict.doNothing())
          .executeTakeFirstOrThrow();
        summary.timers[numInsertedOrUpdatedRows ? 'added' : 'skipped'] += 1;
      }
      await importLists(trx, userId, data.lists, summary);
    });
    return summary;
  };

  return {
    parseExportedData,
    exportUserData,
    importUserData,
  };
};
