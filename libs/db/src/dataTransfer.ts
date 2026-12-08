import { UserRole } from '@runge-bot/core/actions/userRoles';
import type { ChatEventSourceType } from '@runge-bot/core/configuration/chatEvents';
import { parseChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import type {
  ExportedCommand, ExportedCommandDefault, ExportedData, ExportedEvent, ExportedList, ExportedTimer, ImportSummary,
} from '@runge-bot/core/domain/dataTransfer';
import type { CommandPermissionRepository, DataTransfer } from '@runge-bot/core/domain/ports';
import { CHAT_LIST_TIMESTAMP_FIELD } from '@runge-bot/core/domain/lists';
import { createOverlayToken } from './channels';
import { CHANNEL_SETTING_COLUMNS, DEFAULT_SETTING_COLUMNS, settingsToColumns, storedSettingsFromRow } from './channelSettings';
import { sql, type Kysely } from 'kysely';
import type { Database } from './database';
import type { ChatChannelSettingsTable, Tables } from './tables';

type DefaultValues = Record<string, string | string[]>;

export const createDataTransfer = (db: Database, { permissions }: { permissions: CommandPermissionRepository }): DataTransfer => {
  const { kysely } = db;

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
      .select(Object.values(CHANNEL_SETTING_COLUMNS))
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
    const settings = settingsRow ? storedSettingsFromRow(settingsRow) : {};
    return {
      ...(Object.keys(settings).length > 0 ? { settings } : {}),
      commands: await exportCommands(userId),
      events,
      timers,
      lists,
    };
  };

  // The channel row stays because it holds the bot and the overlay token, which exports do not include.
  // Only its settings go back to unset (NULL).
  const deleteUserData = async (trx: Kysely<Tables>, userId: number): Promise<void> => {
    await trx.updateTable('chat_channel_settings').set(DEFAULT_SETTING_COLUMNS).where('user_id', '=', userId).execute();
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

  const importCommands = async (
    trx: Kysely<Tables>,
    userId: number,
    commands: ExportedCommand[],
    summary: ImportSummary,
    replaceExisting: boolean,
  ) => {
    for (const command of commands) {
      const existing = await trx.selectFrom('chat_command_alias')
        .select('chat_command_value_id')
        .distinct()
        .where('user_id', '=', userId)
        .where('alias', 'in', command.aliases)
        .execute();
      if (existing.length > 0) {
        if (replaceExisting) {
          if (existing.length !== 1) {
            throw new Error(`Cannot replace command ${command.aliases.map((alias) => `!${alias}`).join(', ')} because its aliases belong to different commands.`);
          }
          const valueId = existing[0].chat_command_value_id;
          await trx.updateTable('chat_command_value')
            .set({
              value: JSON.stringify(command.definition),
              description: command.description,
              required_role_id: permissions.getCommandPermissionRoleId(command.requiredRole || UserRole.BASIC),
              is_subcommand: Number(command.isSubcommand === true),
            })
            .where('id', '=', valueId)
            .execute();
          await trx.deleteFrom('chat_command_alias').where('chat_command_value_id', '=', valueId).execute();
          for (const alias of command.aliases) {
            await trx.insertInto('chat_command_alias').values({ user_id: userId, alias, chat_command_value_id: valueId }).execute();
          }
          await trx.deleteFrom('chat_command_default_value').where('chat_command_value_id', '=', valueId).execute();
          await insertDefaults(trx, valueId, command.defaults);
          summary.commands.replaced = (summary.commands.replaced ?? 0) + 1;
          continue;
        }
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
   * Imports parsed data for one user in a single transaction. By default, existing data is kept and
   * only missing data is added. `replaceCommands` updates commands with matching aliases while
   * keeping every other item. `force` replaces all data only when `replaceCommands` is false.
   */
  const importUserData = async (
    userId: number,
    data: ExportedData,
    force: boolean,
    replaceCommands = false,
  ): Promise<ImportSummary> => {
    const summary: ImportSummary = {
      settings: { added: 0, skipped: 0 },
      commands: { added: 0, skipped: 0 },
      events: { added: 0, skipped: 0 },
      timers: { added: 0, skipped: 0 },
      lists: { added: 0, skipped: 0 },
    };
    await db.transaction(async (trx) => {
      if (force && !replaceCommands) await deleteUserData(trx, userId);
      if (data.settings && Object.keys(data.settings).length > 0) {
        // Each setting is written only where the channel still uses the default.
        await trx.insertInto('chat_channel_settings')
          .values({ user_id: userId })
          .onConflict((conflict) => conflict.column('user_id').doNothing())
          .execute();
        await trx.insertInto('overlay')
          .values({ user_id: userId, overlay_token: createOverlayToken() })
          .onConflict((conflict) => conflict.column('user_id').doNothing())
          .execute();
        let changed = false;
        for (const [column, value] of Object.entries(settingsToColumns(data.settings))) {
          const settingColumn = column as keyof ChatChannelSettingsTable;
          const { numUpdatedRows } = await trx.updateTable('chat_channel_settings')
            .set({ [settingColumn]: value })
            .where('user_id', '=', userId)
            .where(settingColumn, 'is', null)
            .executeTakeFirst();
          if (numUpdatedRows > 0n) changed = true;
        }
        summary.settings[changed ? 'added' : 'skipped'] += 1;
      }
      await importCommands(trx, userId, data.commands, summary, replaceCommands);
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
    exportUserData,
    importUserData,
  };
};
