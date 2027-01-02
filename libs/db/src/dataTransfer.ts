import { UserRole, normalizeAllowedRoles } from '@runge-bot/core/actions/userRoles';
import type { ChatEventSourceType } from '@runge-bot/core/configuration/chatEvents';
import { parseChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import { portableDiscordConfig } from '@runge-bot/core/useCases/discord';
import type { DiscordConfig } from '@runge-bot/core/domain/discord';
import type {
  ExportedCommand, ExportedCommandDefault, ExportedData, ExportedEvent, ExportedList, ExportedMusic, ExportedOverlay, ExportedOverlayTrigger,
  ExportedTimer, ImportSummary,
} from '@runge-bot/core/domain/dataTransfer';
import { DEFAULT_OVERLAY_HEIGHT, DEFAULT_OVERLAY_WIDTH, type OverlayMediaType } from '@runge-bot/core/domain/overlay';
import type { CommandPermissionRepository, DataTransfer } from '@runge-bot/core/domain/ports';
import { CHAT_LIST_TIMESTAMP_FIELD } from '@runge-bot/core/domain/lists';
import { normalizeReactionText } from '@runge-bot/core/services/reactionMatcher';
import { fitElementToCanvas } from '@runge-bot/core/useCases/overlay';
import { MUSIC_COMMAND, MUSIC_SHORTCUT_NAMES } from '@runge-bot/core/configuration/musicCommands';
import {
  insertMusicPlaylistItem, saveMusicCommand, saveMusicSettings, saveMusicShortcut, selectDisabledMusicShortcuts, selectMusicCommands,
  selectMusicPlaylist, selectMusicSettings,
} from './music';
import { insertChatReaction, selectChatReactions } from './chatReactions';
import { createOverlayToken, ensureChannelStateRow } from './channels';
import { CHANNEL_SETTING_COLUMNS, DEFAULT_SETTING_COLUMNS, settingsToColumns, storedSettingsFromRow } from './channelSettings';
import { sql, type Kysely } from 'kysely';
import type { Database } from './database';
import type { ChatChannelSettingsTable, Tables } from './tables';

type DefaultValues = Record<string, string | string[]>;

/** What a command or an event posts in Discord, as it goes in a file: with the name of the channel where it goes. */
const discordInFile = (config: DiscordConfig, channels: { id: number; name: string }[]) => {
  const chosen = config.channelId || config.channelName ? channels.find(({ id }) => id === config.channelId) : channels[0];
  return portableDiscordConfig({ ...config, channelName: chosen?.name ?? config.channelName });
};

export const createDataTransfer = (db: Database, { permissions }: { permissions: CommandPermissionRepository }): DataTransfer => {
  const { kysely } = db;

  const exportCommands = async (userId: number): Promise<ExportedCommand[]> => {
    const rows = await kysely.selectFrom('chat_command_alias as aliases')
      .innerJoin('chat_command_value as command_values', 'command_values.id', 'aliases.chat_command_value_id')
      .select([
        'command_values.id', 'aliases.alias', 'command_values.value', 'command_values.description',
        'command_values.is_subcommand', 'command_values.counter',
      ])
      .where('aliases.user_id', '=', userId)
      .orderBy('command_values.id')
      .orderBy(sql`aliases.rowid`)
      .execute();
    const roleRows = await kysely.selectFrom('chat_command_role as command_roles')
      .innerJoin('chat_permission_role as roles', 'roles.id', 'command_roles.role_id')
      .select(['command_roles.chat_command_value_id as id', 'roles.role_key'])
      .where('command_roles.chat_command_value_id', 'in', kysely.selectFrom('chat_command_alias')
        .select('chat_command_value_id')
        .where('user_id', '=', userId))
      .execute();
    const rolesByCommand = new Map<number, UserRole[]>();
    for (const row of roleRows) {
      const role = permissions.parseCommandPermissionRole(row.role_key);
      if (!role) throw new Error(`Command ${row.id} has an unknown permission "${row.role_key}".`);
      rolesByCommand.set(row.id, [...(rolesByCommand.get(row.id) || []), role]);
    }
    const defaultRows = await kysely.selectFrom('chat_command_default_value as defaults')
      .select(['defaults.chat_command_value_id', 'defaults.lookup_value', 'defaults.target_field', 'defaults.values_json'])
      .where('defaults.chat_command_value_id', 'in', kysely.selectFrom('chat_command_alias')
        .select('chat_command_value_id')
        .where('user_id', '=', userId))
      .orderBy(sql`defaults.rowid`)
      .execute();

    const discordChannels = await selectDiscordChannels(userId);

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
      const allowedRoles = normalizeAllowedRoles(rolesByCommand.get(row.id) || []);
      const defaults = [...(defaultsByCommand.get(row.id)?.values() || [])];
      const definition = parseChatCommandDefinition(row.value);
      commands.set(row.id, {
        aliases: [`!${row.alias}`],
        description: row.description,
        // Absent is everyone; an empty list is only the broadcaster.
        ...(allowedRoles.includes(UserRole.BASIC) ? {} : { allowedRoles }),
        ...(row.is_subcommand === 1 ? { isSubcommand: true } : {}),
        ...(row.counter ? { counter: row.counter } : {}),
        definition: definition.discord ? { ...definition, discord: discordInFile(definition.discord, discordChannels) } : definition,
        ...(defaults.length > 0 ? { defaults } : {}),
      });
    }
    return [...commands.values()];
  };

  /** The overlay without its token; commands go by their first alias. Undefined when it is untouched. */
  const exportOverlay = async (userId: number): Promise<ExportedOverlay | undefined> => {
    const overlay = await kysely.selectFrom('overlay').select(['id', 'width', 'height']).where('user_id', '=', userId).executeTakeFirst();
    if (!overlay) return undefined;
    const assets = await kysely.selectFrom('overlay_asset')
      .select(['id', 'sha256', 'original_name', 'media_type', 'size_bytes'])
      .where('overlay_id', '=', overlay.id)
      .orderBy('id')
      .execute();
    const shaByAssetId = new Map(assets.map(({ id, sha256 }) => [id, sha256]));
    const triggerRows = await kysely.selectFrom('overlay_trigger')
      .select(['id', 'source_type', 'chat_command_value_id', 'builtin_command', 'event_key', 'enabled', 'cooldown_seconds', 'queued'])
      .where('overlay_id', '=', overlay.id)
      .orderBy('id')
      .execute();
    const elementRows = await kysely.selectFrom('overlay_element')
      .select(['overlay_trigger_id', 'type', 'duration_seconds', 'delay_seconds', 'config_json', 'asset_id'])
      .where('overlay_trigger_id', 'in', triggerRows.length ? triggerRows.map(({ id }) => id) : [-1])
      .orderBy('overlay_trigger_id').orderBy('position')
      .execute();
    const commandIds = triggerRows.flatMap(({ chat_command_value_id: id }) => id === null ? [] : [id]);
    const firstAliases = new Map<number, string>();
    if (commandIds.length > 0) {
      const aliasRows = await kysely.selectFrom('chat_command_alias')
        .select(['chat_command_value_id', 'alias'])
        .where('chat_command_value_id', 'in', commandIds)
        .orderBy(sql`rowid`)
        .execute();
      for (const { chat_command_value_id: id, alias } of aliasRows) if (!firstAliases.has(id)) firstAliases.set(id, alias);
    }
    const triggers: ExportedOverlayTrigger[] = triggerRows.map((row) => {
      const elements = elementRows.filter(({ overlay_trigger_id: id }) => id === row.id).map((element) => ({
        type: element.type,
        durationSeconds: element.duration_seconds,
        ...(element.delay_seconds ? { delaySeconds: element.delay_seconds } : {}),
        config: JSON.parse(element.config_json) as Record<string, unknown>,
        ...(element.asset_id === null ? {} : { asset: shaByAssetId.get(element.asset_id)! }),
      }));
      const settings = { enabled: row.enabled === 1, ...(row.cooldown_seconds ? { cooldownSeconds: row.cooldown_seconds } : {}), ...(row.queued ? { queued: true } : {}), elements };
      if (row.source_type === 'command') return { sourceType: 'command', command: `!${firstAliases.get(row.chat_command_value_id!)}`, ...settings };
      if (row.source_type === 'builtin') return { sourceType: 'builtin', command: `!${row.builtin_command}`, ...settings };
      return { sourceType: row.source_type, eventKey: row.event_key!, ...settings };
    });
    if (triggers.length === 0 && assets.length === 0 && overlay.width === DEFAULT_OVERLAY_WIDTH && overlay.height === DEFAULT_OVERLAY_HEIGHT) {
      return undefined;
    }
    return {
      width: overlay.width,
      height: overlay.height,
      triggers,
      assets: assets.map((asset) => ({
        sha256: asset.sha256,
        originalName: asset.original_name,
        mediaType: asset.media_type as OverlayMediaType,
        sizeBytes: asset.size_bytes,
      })),
    };
  };

  /** Undefined while the channel never touched its music. */
  const exportMusic = async (userId: number): Promise<ExportedMusic | undefined> => {
    const commands = [...await selectMusicCommands(kysely, permissions, userId)].map(([name, command]) => ({ name, ...command }));
    const disabledShortcuts = await selectDisabledMusicShortcuts(kysely, userId);
    const playlist = (await selectMusicPlaylist(kysely, userId)).map(({ provider, trackId, title, artist }) => ({ provider, trackId, title, artist }));
    const row = await kysely.selectFrom('music_settings').select('user_id').where('user_id', '=', userId).executeTakeFirst();
    if (!row && !commands.length && !disabledShortcuts.length && !playlist.length) return undefined;
    // Paused is of the moment, like the queue.
    return { settings: { ...await selectMusicSettings(kysely, permissions, userId), paused: false }, commands, disabledShortcuts, playlist };
  };

  const selectDiscordChannels = (userId: number) => (
    kysely.selectFrom('discord_channel').select(['id', 'name']).where('user_id', '=', userId).orderBy('id').execute()
  );

  const exportUserData = async (userId: number): Promise<ExportedData> => {
    const settingsRow = await kysely.selectFrom('chat_channel_settings')
      .select(Object.values(CHANNEL_SETTING_COLUMNS))
      .where('user_id', '=', userId)
      .executeTakeFirst();
    const reactions = (await selectChatReactions(kysely, userId)).map(({ phrases, action, description, cooldownSeconds }) => (
      { phrases, action, description, cooldownSeconds }
    ));
    const discordChannels = await selectDiscordChannels(userId);
    const eventRows = await kysely.selectFrom('chat_event')
      .select(['source_type', 'event_key', 'action', 'description', 'discord', 'cooldown_seconds'])
      .where('user_id', '=', userId)
      .orderBy(sql`rowid`)
      .execute();
    const events: ExportedEvent[] = eventRows.map((row) => ({
      sourceType: row.source_type as ChatEventSourceType,
      eventKey: row.event_key,
      action: row.action,
      description: row.description,
      ...(row.discord ? { discord: discordInFile(JSON.parse(row.discord) as DiscordConfig, discordChannels) } : {}),
      ...(row.cooldown_seconds ? { cooldownSeconds: row.cooldown_seconds } : {}),
    }));
    const timers: ExportedTimer[] = await kysely.selectFrom('chat_timer')
      .select(['name', 'interval_minutes as intervalMinutes', 'min_chat_lines as minChatLines', 'action', 'description'])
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
    const overlay = await exportOverlay(userId);
    const music = await exportMusic(userId);
    return {
      ...(Object.keys(settings).length > 0 ? { settings } : {}),
      commands: await exportCommands(userId),
      reactions,
      events,
      timers,
      lists,
      ...(overlay ? { overlay } : {}),
      ...(music ? { music } : {}),
    };
  };

  // The channel row stays because it holds the bot, and the overlay row because it holds the token:
  // exports include neither. Settings go back to unset (NULL) and the overlay to its default canvas
  // without triggers; its file library stays. Commands are replaced apart (replaceAllCommands), so
  // the ones the file keeps also keep their ID and what points to it.
  const deleteUserData = async (trx: Kysely<Tables>, userId: number): Promise<void> => {
    await trx.updateTable('chat_channel_settings').set(DEFAULT_SETTING_COLUMNS).where('user_id', '=', userId).execute();
    await trx.updateTable('overlay').set({ width: DEFAULT_OVERLAY_WIDTH, height: DEFAULT_OVERLAY_HEIGHT }).where('user_id', '=', userId).execute();
    await trx.deleteFrom('overlay_trigger')
      .where('overlay_id', 'in', trx.selectFrom('overlay').select('id').where('user_id', '=', userId))
      .execute();
    // Everything of the music but the keys of the providers, which no export has.
    await trx.deleteFrom('music_queue_item').where('user_id', '=', userId).execute();
    await trx.deleteFrom('music_playlist_item').where('user_id', '=', userId).execute();
    await trx.deleteFrom('music_command').where('user_id', '=', userId).execute();
    await trx.deleteFrom('music_settings').where('user_id', '=', userId).execute();
    await trx.deleteFrom('chat_reaction').where('user_id', '=', userId).execute();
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

  /** Writes a command over an existing ID (its aliases and defaults are replaced) or as a new one. */
  const writeCommand = async (trx: Kysely<Tables>, userId: number, command: ExportedCommand, valueId?: number): Promise<number> => {
    const values = {
      value: JSON.stringify(command.definition),
      description: command.description,
      is_subcommand: Number(command.isSubcommand === true),
      // A file without it (an older one, or a single command) leaves the number that is there.
      ...(command.counter === undefined ? {} : { counter: command.counter }),
    };
    let id: number;
    if (valueId === undefined) {
      id = Number((await trx.insertInto('chat_command_value').values(values).executeTakeFirstOrThrow()).insertId);
    } else {
      id = valueId;
      await trx.updateTable('chat_command_value').set(values).where('id', '=', id).execute();
      await trx.deleteFrom('chat_command_alias').where('chat_command_value_id', '=', id).execute();
      await trx.deleteFrom('chat_command_default_value').where('chat_command_value_id', '=', id).execute();
    }
    for (const alias of command.aliases) {
      await trx.insertInto('chat_command_alias').values({ user_id: userId, alias, chat_command_value_id: id }).execute();
    }
    await trx.deleteFrom('chat_command_role').where('chat_command_value_id', '=', id).execute();
    const allowedRoles = command.allowedRoles || [UserRole.BASIC];
    if (allowedRoles.length > 0) {
      await trx.insertInto('chat_command_role')
        .values(allowedRoles.map((role) => ({ chat_command_value_id: id, role_id: permissions.getCommandPermissionRoleId(role) })))
        .execute();
    }
    await insertDefaults(trx, id, command.defaults);
    return id;
  };

  /**
   * Adds the commands of the file. With `replaceExisting`, a command whose aliases all belong to
   * one stored command replaces it in place; otherwise existing commands only gain missing defaults.
   */
  const importCommands = async (
    trx: Kysely<Tables>,
    userId: number,
    commands: ExportedCommand[],
    summary: ImportSummary,
    replaceExisting: boolean,
  ) => {
    // The names the music of the channel uses are not free, like the ones of its commands.
    const reserved = (await selectMusicSettings(trx, permissions, userId)).enabled ? [MUSIC_COMMAND.slice(1), ...MUSIC_SHORTCUT_NAMES] : [];
    const disabled: string[] = reserved.length ? await selectDisabledMusicShortcuts(trx, userId) : [];
    for (const command of commands) {
      if (command.aliases.some((alias) => reserved.includes(alias) && !disabled.includes(alias))) {
        summary.commands.skipped += 1;
        continue;
      }
      const existing = await trx.selectFrom('chat_command_alias')
        .select('chat_command_value_id')
        .distinct()
        .where('user_id', '=', userId)
        .where('alias', 'in', command.aliases)
        .execute();
      if (existing.length === 0) {
        await writeCommand(trx, userId, command);
        summary.commands.added += 1;
      } else if (replaceExisting) {
        if (existing.length !== 1) {
          throw new Error(`Cannot replace command ${command.aliases.map((alias) => `!${alias}`).join(', ')} because its aliases belong to different commands.`);
        }
        await writeCommand(trx, userId, command, existing[0].chat_command_value_id);
        summary.commands.replaced = (summary.commands.replaced ?? 0) + 1;
      } else {
        if (existing.length === 1) await insertDefaults(trx, existing[0].chat_command_value_id, command.defaults);
        summary.commands.skipped += 1;
      }
    }
  };

  /**
   * Leaves exactly the commands of the file. Each one keeps the ID of the stored command named by
   * its first alias, so whatever points to that ID (its overlay triggers) stays with it; the
   * commands the file does not have are deleted, and their triggers with them.
   */
  const replaceAllCommands = async (trx: Kysely<Tables>, userId: number, commands: ExportedCommand[], summary: ImportSummary) => {
    const stored = await trx.selectFrom('chat_command_alias').select(['alias', 'chat_command_value_id']).where('user_id', '=', userId).execute();
    const idByAlias = new Map(stored.map(({ alias, chat_command_value_id: id }) => [alias, id]));
    const keptIds = commands.map((command) => idByAlias.get(command.aliases[0]));
    const kept = new Set(keptIds.filter((id): id is number => id !== undefined));
    const removed = [...new Set(stored.map(({ chat_command_value_id: id }) => id))].filter((id) => !kept.has(id));
    await trx.deleteFrom('chat_command_alias').where('user_id', '=', userId).execute();
    if (removed.length > 0) await trx.deleteFrom('chat_command_value').where('id', 'in', removed).execute();
    for (const [index, command] of commands.entries()) {
      const id = keptIds[index];
      await writeCommand(trx, userId, command, id);
      if (id === undefined) summary.commands.added += 1;
      else summary.commands.replaced = (summary.commands.replaced ?? 0) + 1;
    }
  };

  /**
   * Adds the overlay of the file: its files must already be in the channel library (same SHA-256).
   * Triggers the channel has are kept as they are (a forced import removed them all first), except
   * the alerts of the commands `replaceCommands` replaced, which the file's replace. Elements made on
   * another canvas are fitted to the channel's (fitElementToCanvas).
   */
  const importOverlay = async (
    trx: Kysely<Tables>,
    userId: number,
    overlay: ExportedOverlay,
    { force, replaceCommands }: { force: boolean; replaceCommands: boolean },
    summary: ImportSummary,
  ) => {
    const stored = await trx.selectFrom('overlay').select(['id', 'width', 'height']).where('user_id', '=', userId).executeTakeFirstOrThrow();
    let canvas = { width: stored.width, height: stored.height };
    if (force || (stored.width === DEFAULT_OVERLAY_WIDTH && stored.height === DEFAULT_OVERLAY_HEIGHT)) {
      canvas = { width: overlay.width, height: overlay.height };
      await trx.updateTable('overlay').set(canvas).where('id', '=', stored.id).execute();
    }
    const assetRows = await trx.selectFrom('overlay_asset').select(['id', 'sha256']).where('overlay_id', '=', stored.id).execute();
    const assetIdBySha = new Map(assetRows.map(({ id, sha256 }) => [sha256, id]));
    for (const trigger of overlay.triggers) {
      let columns: { source_type: ExportedOverlayTrigger['sourceType']; chat_command_value_id: number | null; builtin_command: string | null; event_key: string | null };
      if (!('command' in trigger)) {
        columns = { source_type: trigger.sourceType, chat_command_value_id: null, builtin_command: null, event_key: trigger.eventKey };
      } else if (trigger.sourceType === 'command') {
        const alias = trigger.command.replace(/^!/, '');
        const owner = await trx.selectFrom('chat_command_alias').select('chat_command_value_id')
          .where('user_id', '=', userId).where('alias', '=', alias).executeTakeFirst();
        if (!owner) throw new Error(`The overlay of ${trigger.command} needs that command, which the channel does not have.`);
        columns = { source_type: 'command', chat_command_value_id: owner.chat_command_value_id, builtin_command: null, event_key: null };
      } else {
        columns = { source_type: 'builtin', chat_command_value_id: null, builtin_command: trigger.command.replace(/^!/, ''), event_key: null };
      }
      const existing = await trx.selectFrom('overlay_trigger').select('id')
        .where('overlay_id', '=', stored.id)
        .where('source_type', '=', columns.source_type)
        .where('chat_command_value_id', 'is', columns.chat_command_value_id)
        .where('builtin_command', 'is', columns.builtin_command)
        .where('event_key', 'is', columns.event_key)
        .executeTakeFirst();
      const replacing = !!existing && replaceCommands && columns.source_type === 'command';
      if (existing && !replacing) {
        summary.overlay.skipped += 1;
        continue;
      }
      // Its elements go with it (ON DELETE CASCADE).
      if (existing) await trx.deleteFrom('overlay_trigger').where('id', '=', existing.id).execute();
      const { insertId } = await trx.insertInto('overlay_trigger')
        .values({ overlay_id: stored.id, ...columns, enabled: Number(trigger.enabled), cooldown_seconds: trigger.cooldownSeconds || null, queued: trigger.queued ? 1 : null })
        .executeTakeFirstOrThrow();
      for (const [position, element] of trigger.elements.entries()) {
        const assetId = element.asset === undefined ? null : assetIdBySha.get(element.asset);
        if (assetId === undefined) throw new Error('An overlay element uses a file that is not in the channel library: import the export archive (.zip).');
        await trx.insertInto('overlay_element').values({
          overlay_trigger_id: Number(insertId),
          position,
          type: element.type,
          duration_seconds: element.durationSeconds,
          delay_seconds: element.delaySeconds ?? 0,
          config_json: JSON.stringify(fitElementToCanvas(element.config, overlay, canvas)),
          asset_id: assetId,
        }).execute();
      }
      if (replacing) summary.overlay.replaced = (summary.overlay.replaced ?? 0) + 1;
      else summary.overlay.added += 1;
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
   * Adds the songs the playlist lacks and, in a channel that never touched its music (or a forced import), the
   * settings and commands. A name one of the channel's commands has stays off, as when it is turned on in the panel.
   */
  const importMusic = async (trx: Kysely<Tables>, userId: number, music: ExportedMusic, force: boolean, summary: ImportSummary) => {
    const configured = await trx.selectFrom('music_settings').select('user_id').where('user_id', '=', userId).executeTakeFirst()
      ?? await trx.selectFrom('music_command').select('user_id').where('user_id', '=', userId).executeTakeFirst();
    let changed = false;
    if (music.settings && (force || !configured)) {
      const taken = new Set((await trx.selectFrom('chat_command_alias').select('alias').where('user_id', '=', userId).execute()).map(({ alias }) => alias));
      const enabled = music.settings.enabled && !taken.has(MUSIC_COMMAND.slice(1));
      await saveMusicSettings(trx, permissions, userId, { ...music.settings, enabled });
      for (const { name, ...command } of music.commands) await saveMusicCommand(trx, permissions, userId, name, command);
      for (const name of MUSIC_SHORTCUT_NAMES) {
        if (music.disabledShortcuts.includes(name) || taken.has(name)) await saveMusicShortcut(trx, userId, name, false);
      }
      changed = true;
    }
    for (const song of music.playlist) if (await insertMusicPlaylistItem(trx, userId, song)) changed = true;
    summary.music[changed ? 'added' : 'skipped'] += 1;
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
      reactions: { added: 0, skipped: 0 },
      events: { added: 0, skipped: 0 },
      timers: { added: 0, skipped: 0 },
      lists: { added: 0, skipped: 0 },
      overlay: { added: 0, skipped: 0 },
      music: { added: 0, skipped: 0 },
    };
    await db.transaction(async (trx) => {
      // The channel rows (settings with the bot, and the overlay with its token) are never replaced.
      await trx.insertInto('chat_channel_settings')
        .values({ user_id: userId })
        .onConflict((conflict) => conflict.column('user_id').doNothing())
        .execute();
      await trx.insertInto('overlay')
        .values({ user_id: userId, token: createOverlayToken() })
        .onConflict((conflict) => conflict.column('user_id').doNothing())
        .execute();
      await ensureChannelStateRow(trx, userId);
      if (force && !replaceCommands) await deleteUserData(trx, userId);
      if (data.settings && Object.keys(data.settings).length > 0) {
        // Each setting is written only where the channel still uses the default.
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
      if (force && !replaceCommands) await replaceAllCommands(trx, userId, data.commands, summary);
      else await importCommands(trx, userId, data.commands, summary, replaceCommands);
      // A phrase fires one reaction, so one of the channel with any of the same phrases stays as it is.
      const takenPhrases = new Set((await selectChatReactions(trx, userId)).flatMap(({ phrases }) => phrases.map(normalizeReactionText)));
      for (const reaction of data.reactions) {
        if (reaction.phrases.some((phrase) => takenPhrases.has(normalizeReactionText(phrase)))) {
          summary.reactions.skipped += 1;
          continue;
        }
        await insertChatReaction(trx, userId, reaction);
        summary.reactions.added += 1;
      }
      for (const event of data.events) {
        const { numInsertedOrUpdatedRows } = await trx.insertInto('chat_event')
          .values({ user_id: userId, source_type: event.sourceType, event_key: event.eventKey, action: event.action, description: event.description, discord: event.discord ? JSON.stringify(event.discord) : null, cooldown_seconds: event.cooldownSeconds ?? null })
          .onConflict((conflict) => conflict.doNothing())
          .executeTakeFirstOrThrow();
        summary.events[numInsertedOrUpdatedRows ? 'added' : 'skipped'] += 1;
      }
      for (const timer of data.timers) {
        const { numInsertedOrUpdatedRows } = await trx.insertInto('chat_timer')
          .values({ user_id: userId, name: timer.name, interval_minutes: timer.intervalMinutes, min_chat_lines: timer.minChatLines, action: timer.action, description: timer.description })
          .onConflict((conflict) => conflict.doNothing())
          .executeTakeFirstOrThrow();
        summary.timers[numInsertedOrUpdatedRows ? 'added' : 'skipped'] += 1;
      }
      await importLists(trx, userId, data.lists, summary);
      if (data.overlay) await importOverlay(trx, userId, data.overlay, { force: force && !replaceCommands, replaceCommands }, summary);
      if (data.music) await importMusic(trx, userId, data.music, force && !replaceCommands, summary);
    });
    return summary;
  };

  return {
    exportUserData,
    importUserData,
  };
};
