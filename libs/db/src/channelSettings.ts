import { UserRole } from '@runge-bot/core/actions/userRoles';
import { isAdminCommand, isChannelSettingsCommand } from '@runge-bot/core/configuration/builtinCommands';
import type { ChannelSettingsRepository, CommandPermissionRepository } from '@runge-bot/core/domain/ports';
import {
  CHANNEL_SETTING_KEYS,
  ChannelSettingKey,
  ChannelSettings,
  ChannelSettingsChanges,
  DEFAULT_CHANNEL_SETTINGS,
  StoredChannelSettings,
} from '@runge-bot/core/domain/settings';
import { createOverlayToken, ensureChannelStateRow } from './channels';
import type { Database } from './database';
import type { ChatChannelSettingsTable } from './tables';

type SettingsRow = Pick<ChatChannelSettingsTable, (typeof CHANNEL_SETTING_COLUMNS)[ChannelSettingKey]>;

/** The chat_channel_settings column of each setting. NULL in a column means the default. */
export const CHANNEL_SETTING_COLUMNS = {
  allowModAdminCommands: 'allow_mod_admin_commands',
  aiUrl: 'ai_url',
  aiHelperEnabled: 'ai_helper_enabled',
  aiChatEnabled: 'ai_chat_enabled',
  aiChatLanguage: 'ai_chat_language',
  aiModel: 'ai_model',
  aiMemoryMessages: 'ai_memory_messages',
  aiCooldownSeconds: 'ai_cooldown_seconds',
  aiTrigger: 'ai_trigger',
  allowModPanel: 'allow_mod_panel',
  commandPrefix: 'command_prefix',
} as const satisfies Record<ChannelSettingKey, keyof ChatChannelSettingsTable>;

const SETTING_COLUMN_NAMES = CHANNEL_SETTING_KEYS.map((key) => CHANNEL_SETTING_COLUMNS[key]);

/** The settings a row changed (its columns that are not NULL). */
export const storedSettingsFromRow = (row: SettingsRow): StoredChannelSettings => {
  const settings: Record<string, unknown> = {};
  for (const key of CHANNEL_SETTING_KEYS) {
    const value = row[CHANNEL_SETTING_COLUMNS[key]];
    if (value === null) continue;
    settings[key] = typeof DEFAULT_CHANNEL_SETTINGS[key] === 'boolean' ? value === 1 : value;
  }
  return settings as StoredChannelSettings;
};

/** The column values of some settings; null stays null (back to the default). */
export const settingsToColumns = (settings: ChannelSettingsChanges): Partial<SettingsRow> => {
  const columns: Record<string, unknown> = {};
  for (const key of CHANNEL_SETTING_KEYS) {
    if (!(key in settings)) continue;
    const value = settings[key];
    columns[CHANNEL_SETTING_COLUMNS[key]] = typeof value === 'boolean' ? Number(value) : value;
  }
  return columns as Partial<SettingsRow>;
};

/** Every setting column set to NULL: the channel back to the defaults. */
export const DEFAULT_SETTING_COLUMNS = Object.fromEntries(
  SETTING_COLUMN_NAMES.map((column) => [column, null]),
) as { [Column in keyof SettingsRow]: null };

export const createChannelSettingsRepository = (db: Database, { permissions }: { permissions: CommandPermissionRepository }): ChannelSettingsRepository => {
  const { kysely } = db;

  const storedByChannelId = new Map<number, StoredChannelSettings>();

  /** Loads every channel's settings into memory, so permission checks stay synchronous. */
  const refreshChannelSettings = async (): Promise<void> => {
    const rows = await kysely.selectFrom('chat_channel_settings')
      .select(['user_id', ...SETTING_COLUMN_NAMES])
      .execute();
    storedByChannelId.clear();
    for (const row of rows) storedByChannelId.set(row.user_id, storedSettingsFromRow(row));
  };

  const getStoredChannelSettings = (channelId: number): StoredChannelSettings => ({
    ...storedByChannelId.get(channelId),
  });

  const getChannelSettings = (channelId: number): ChannelSettings => ({
    ...DEFAULT_CHANNEL_SETTINGS,
    ...storedByChannelId.get(channelId),
  });

  const saveChannelSettings = async (channelId: number, changes: ChannelSettingsChanges): Promise<void> => {
    const columns = settingsToColumns(changes);
    if (Object.keys(columns).length === 0) return;
    await kysely.insertInto('chat_channel_settings')
      .values({ user_id: channelId, ...columns })
      .onConflict((conflict) => conflict.column('user_id').doUpdateSet(columns))
      .execute();
    await kysely.insertInto('overlay')
      .values({ user_id: channelId, token: createOverlayToken() })
      .onConflict((conflict) => conflict.column('user_id').doNothing())
      .execute();
    await ensureChannelStateRow(kysely, channelId);
    const stored: Record<string, unknown> = { ...storedByChannelId.get(channelId) };
    for (const key of CHANNEL_SETTING_KEYS) {
      if (!(key in changes)) continue;
      if (changes[key] === null) delete stored[key];
      else stored[key] = changes[key];
    }
    storedByChannelId.set(channelId, stored as StoredChannelSettings);
  };

  /**
   * Role required to run a built-in command in a channel: admin commands drop to moderators
   * when the broadcaster allows it, except the command that changes that option.
   */
  const getBuiltinCommandRequiredRole = (channelId: number, command: string): UserRole | undefined => {
    const role = permissions.getBuiltinCommandRole(command);
    if (
      role
      && isAdminCommand(command)
      && !isChannelSettingsCommand(command)
      && getChannelSettings(channelId).allowModAdminCommands
    ) {
      return UserRole.MOD;
    }
    return role;
  };

  return {
    refreshChannelSettings,
    getChannelSettings,
    getStoredChannelSettings,
    saveChannelSettings,
    getBuiltinCommandRequiredRole,
  };
};
