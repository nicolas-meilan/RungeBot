import { UserRole } from '../actions/userRoles';
import { isAdminCommand, isChannelSettingsCommand } from '../configuration/builtinCommands';
import type { CommandPermissionRepository } from './commandPermissions';
import { createOverlayToken } from './channels';
import type { Database } from './database';

/** Per-broadcaster options changed from the chat. */
export type ChannelSettings = {
  allowModAdminCommands: boolean;
};

export const DEFAULT_CHANNEL_SETTINGS: ChannelSettings = {
  allowModAdminCommands: false,
};

type SettingsRow = { twitch_id: string; allow_mod_admin_commands: number | null };

/** Per-broadcaster options changed from the chat, kept in memory so permission checks stay synchronous. */
export interface ChannelSettingsRepository {
  refreshChannelSettings: () => Promise<void>;
  getChannelSettings: (twitchId: string) => ChannelSettings;
  setAllowModAdminCommands: (twitchId: string, allow: boolean) => Promise<void>;
  getBuiltinCommandRequiredRole: (twitchId: string, command: string) => UserRole | undefined;
}

export const createChannelSettingsRepository = (db: Database, { permissions }: { permissions: CommandPermissionRepository }): ChannelSettingsRepository => {
  const { run, all } = db;

  const settingsByTwitchId = new Map<string, ChannelSettings>();

  /** Loads every broadcaster's settings into memory, so permission checks stay synchronous. */
  const refreshChannelSettings = async (): Promise<void> => {
    const rows = await all<SettingsRow>(`
      SELECT users.twitch_id, settings.allow_mod_admin_commands
      FROM chat_channel_settings AS settings
      JOIN "user" AS users ON users.id = settings.user_id
    `);
    settingsByTwitchId.clear();
    for (const row of rows) {
      settingsByTwitchId.set(row.twitch_id, {
        allowModAdminCommands: row.allow_mod_admin_commands === null
          ? DEFAULT_CHANNEL_SETTINGS.allowModAdminCommands
          : row.allow_mod_admin_commands === 1,
      });
    }
  };

  const getChannelSettings = (twitchId: string): ChannelSettings => (
    settingsByTwitchId.get(twitchId) || DEFAULT_CHANNEL_SETTINGS
  );

  const setAllowModAdminCommands = async (twitchId: string, allow: boolean): Promise<void> => {
    await run(`
      INSERT INTO chat_channel_settings (user_id, allow_mod_admin_commands, overlay_token)
      SELECT id, ?, ? FROM "user" WHERE twitch_id = ?
      ON CONFLICT(user_id) DO UPDATE SET allow_mod_admin_commands = excluded.allow_mod_admin_commands
    `, [Number(allow), createOverlayToken(), twitchId]);
    settingsByTwitchId.set(twitchId, { ...getChannelSettings(twitchId), allowModAdminCommands: allow });
  };

  /**
   * Role required to run a built-in command for a broadcaster: admin commands drop to moderators
   * when the broadcaster allows it, except the command that changes that option.
   */
  const getBuiltinCommandRequiredRole = (twitchId: string, command: string): UserRole | undefined => {
    const role = permissions.getBuiltinCommandRole(command);
    if (
      role
      && isAdminCommand(command)
      && !isChannelSettingsCommand(command)
      && getChannelSettings(twitchId).allowModAdminCommands
    ) {
      return UserRole.MOD;
    }
    return role;
  };

  return {
    refreshChannelSettings,
    getChannelSettings,
    setAllowModAdminCommands,
    getBuiltinCommandRequiredRole,
  };
};
