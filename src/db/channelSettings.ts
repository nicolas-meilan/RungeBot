import db from './index';
import { UserRole } from '../actions/userRoles';
import { isAdminCommand, isChannelSettingsCommand } from '../configuration/builtinCommands';
import { getBuiltinCommandRole } from './commandPermissions';
import { createOverlayToken } from './channels';

/** Per-broadcaster options changed from the chat. */
export type ChannelSettings = {
  allowModAdminCommands: boolean;
};

export const DEFAULT_CHANNEL_SETTINGS: ChannelSettings = {
  allowModAdminCommands: false,
};

type SettingsRow = { twitch_id: string; allow_mod_admin_commands: number | null };

const settingsByTwitchId = new Map<string, ChannelSettings>();

const run = (query: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  db.run(query, params, (error) => (error ? reject(error) : resolve()));
});

const all = <T>(query: string, params: unknown[] = []): Promise<T[]> => new Promise((resolve, reject) => {
  db.all<T>(query, params, (error, rows) => (error ? reject(error) : resolve(rows)));
});

/** Loads every broadcaster's settings into memory, so permission checks stay synchronous. */
export const refreshChannelSettings = async (): Promise<void> => {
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

export const getChannelSettings = (twitchId: string): ChannelSettings => (
  settingsByTwitchId.get(twitchId) || DEFAULT_CHANNEL_SETTINGS
);

export const setAllowModAdminCommands = async (twitchId: string, allow: boolean): Promise<void> => {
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
export const getBuiltinCommandRequiredRole = (twitchId: string, command: string): UserRole | undefined => {
  const role = getBuiltinCommandRole(command);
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
