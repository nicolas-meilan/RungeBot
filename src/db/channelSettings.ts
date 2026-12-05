import { UserRole } from '../actions/userRoles';
import { isAdminCommand, isChannelSettingsCommand } from '../configuration/builtinCommands';
import type { ChannelSettingsRepository, CommandPermissionRepository } from '../domain/ports';
import { ChannelSettings, DEFAULT_CHANNEL_SETTINGS } from '../domain/settings';
import { createOverlayToken } from './channels';
import type { Database } from './database';

export const createChannelSettingsRepository = (db: Database, { permissions }: { permissions: CommandPermissionRepository }): ChannelSettingsRepository => {
  const { kysely } = db;

  const settingsByChannelId = new Map<number, ChannelSettings>();

  /** Loads every channel's settings into memory, so permission checks stay synchronous. */
  const refreshChannelSettings = async (): Promise<void> => {
    const rows = await kysely.selectFrom('chat_channel_settings')
      .select(['user_id', 'allow_mod_admin_commands'])
      .execute();
    settingsByChannelId.clear();
    for (const row of rows) {
      settingsByChannelId.set(row.user_id, {
        allowModAdminCommands: row.allow_mod_admin_commands === null
          ? DEFAULT_CHANNEL_SETTINGS.allowModAdminCommands
          : row.allow_mod_admin_commands === 1,
      });
    }
  };

  const getChannelSettings = (channelId: number): ChannelSettings => (
    settingsByChannelId.get(channelId) || DEFAULT_CHANNEL_SETTINGS
  );

  const setAllowModAdminCommands = async (channelId: number, allow: boolean): Promise<void> => {
    await kysely.insertInto('chat_channel_settings')
      .values({ user_id: channelId, allow_mod_admin_commands: Number(allow), overlay_token: createOverlayToken() })
      .onConflict((conflict) => conflict.column('user_id').doUpdateSet((eb) => ({
        allow_mod_admin_commands: eb.ref('excluded.allow_mod_admin_commands'),
      })))
      .execute();
    settingsByChannelId.set(channelId, { ...getChannelSettings(channelId), allowModAdminCommands: allow });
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
    setAllowModAdminCommands,
    getBuiltinCommandRequiredRole,
  };
};
