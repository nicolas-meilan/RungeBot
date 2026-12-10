import { beforeEach, describe, expect, it } from 'vitest';
import { bootApp, bootSchemaOnly, execute, query, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import { getBuiltinCommandRoleGroups } from '@runge-bot/db/commandPermissions';
import { DEFAULT_CHANNEL_SETTINGS } from '@runge-bot/core/domain/settings';

type Permissions = import('@runge-bot/core/domain/ports').Repositories['permissions'];

const ROLES = [UserRole.BASIC, UserRole.SUBSCRIPTOR, UserRole.VIP, UserRole.MOD, UserRole.BOT, UserRole.BROADCASTER];

describe('command permissions', () => {
  let permissions: Permissions;

  beforeEach(async () => {
    await bootApp();
    permissions = getBootedRepos().permissions;
  });

  it('seeds the six roles in order with their descriptions', async () => {
    expect(await query('SELECT role_key, description, sort_order FROM chat_permission_role ORDER BY sort_order')).toEqual([
      { role_key: 'basic', description: 'todos', sort_order: 0 },
      { role_key: 'subscriptor', description: 'suscriptor o superior', sort_order: 1 },
      { role_key: 'vip', description: 'vip o superior', sort_order: 2 },
      { role_key: 'mod', description: 'moderador o superior', sort_order: 3 },
      { role_key: 'bot', description: 'bot o broadcaster', sort_order: 4 },
      { role_key: 'broadcaster', description: 'broadcaster', sort_order: 5 },
    ]);
    expect(permissions.getCommandPermissionDescription(UserRole.MOD)).toBe('moderador o superior');
  });

  it('gives each role access to its own level and every level above it', () => {
    const matrix = ROLES.map((viewer) => ROLES.map((required) => Number(permissions.roleHasCommandAccess(viewer, required))));
    expect(matrix).toEqual([
      [1, 0, 0, 0, 0, 0],
      [1, 1, 0, 0, 0, 0],
      [1, 1, 1, 0, 0, 0],
      [1, 1, 1, 1, 0, 0],
      [1, 1, 1, 1, 1, 0],
      [1, 1, 1, 1, 1, 1],
    ]);
  });

  it('lets a command call commands of the same or a lower permission only', () => {
    expect(permissions.areCommandRolesCompatible(UserRole.MOD, UserRole.VIP)).toBe(true);
    expect(permissions.areCommandRolesCompatible(UserRole.MOD, UserRole.MOD)).toBe(true);
    expect(permissions.areCommandRolesCompatible(UserRole.VIP, UserRole.MOD)).toBe(false);
    expect(permissions.areCommandRolesCompatible(UserRole.BROADCASTER, UserRole.BASIC)).toBe(true);
    expect(permissions.areCommandRolesCompatible(UserRole.BASIC, UserRole.BROADCASTER)).toBe(false);
  });

  it('parses role aliases in Spanish and English, with or without !', () => {
    expect(permissions.parseCommandPermissionRole('moderador')).toBe(UserRole.MOD);
    expect(permissions.parseCommandPermissionRole(' SUB ')).toBe(UserRole.SUBSCRIPTOR);
    expect(permissions.parseCommandPermissionRole('!streamer')).toBe(UserRole.BROADCASTER);
    expect(permissions.parseCommandPermissionRole('publico')).toBe(UserRole.BASIC);
    expect(permissions.parseCommandPermissionRole('admin')).toBeUndefined();
    expect(permissions.isCommandPermissionRole('MOD')).toBe(true);
    expect(permissions.isCommandPermissionRole('moderador')).toBe(false);
  });

  it('stores the role of every built-in command from the seed groups', () => {
    expect(permissions.getBuiltinCommandRole('!help')).toBe(UserRole.BASIC);
    expect(permissions.getBuiltinCommandRole('commands')).toBe(UserRole.BASIC);
    expect(permissions.getBuiltinCommandRole('!addcommand')).toBe(UserRole.BROADCASTER);
    expect(permissions.getBuiltinCommandRole('!custom')).toBeUndefined();
    expect(getBuiltinCommandRoleGroups()).toEqual([
      { group: 'info', requiredRole: 'BASIC' },
      { group: 'admin', requiredRole: 'BROADCASTER' },
    ]);
  });

  it('removes permissions of built-in commands that no longer exist and keeps custom role changes', async () => {
    await execute('INSERT INTO chat_builtin_command_permission (alias, required_role_id) VALUES (?, 1)', ['oldcommand']);
    await execute("DELETE FROM chat_permission_access WHERE required_role_id = (SELECT id FROM chat_permission_role WHERE role_key = 'vip') AND viewer_role_id = (SELECT id FROM chat_permission_role WHERE role_key = 'mod')");
    await permissions.initializeCommandPermissions([{ alias: '!help', requiredRole: UserRole.VIP }]);

    expect(await query('SELECT alias FROM chat_builtin_command_permission')).toEqual([{ alias: 'help' }]);
    expect(permissions.getBuiltinCommandRole('!help')).toBe(UserRole.VIP);
    expect(permissions.roleHasCommandAccess(UserRole.MOD, UserRole.VIP)).toBe(false);
    expect(await query('SELECT COUNT(*) AS count FROM chat_permission_role')).toEqual([{ count: 6 }]);
  });

  it('maps roles to their database IDs', async () => {
    const [{ id }] = await query<{ id: number }>("SELECT id FROM chat_permission_role WHERE role_key = 'vip'");
    expect(permissions.getCommandPermissionRoleId(UserRole.VIP)).toBe(id);
  });
});

describe('command permissions before initialization', () => {
  it('refuses to answer until they are loaded', async () => {
    await bootSchemaOnly();
    const permissions = getBootedRepos().permissions;
    expect(() => permissions.parseCommandPermissionRole('mod')).toThrow('Command permissions have not been initialized.');
    expect(() => permissions.roleHasCommandAccess(UserRole.MOD, UserRole.MOD)).toThrow('have not been initialized');
    expect(() => permissions.getBuiltinCommandRole('!help')).toThrow('have not been initialized');
  });

  it('fails on roles in the database that the seed does not know', async () => {
    await bootSchemaOnly();
    await execute("INSERT INTO chat_permission_role (role_key, description, sort_order) VALUES ('owner', 'x', 99)");
    const permissions = getBootedRepos().permissions;
    await expect(permissions.initializeCommandPermissions([])).rejects.toThrow('Unsupported permission role "owner" in database.');
  });
});

describe('channel settings', () => {
  beforeEach(async () => {
    await bootApp();
  });

  it('defaults to admin commands for the broadcaster only', async () => {
    const settings = getBootedRepos().channelSettings;
    expect(settings.getChannelSettings(OWNER_USER_ID)).toEqual(DEFAULT_CHANNEL_SETTINGS);
    expect(settings.getBuiltinCommandRequiredRole(OWNER_USER_ID, '!addcommand')).toBe(UserRole.BROADCASTER);
  });

  it('lets moderators use admin commands when allowed, except the setting command itself', async () => {
    const settings = getBootedRepos().channelSettings;
    await settings.saveChannelSettings(OWNER_USER_ID, { allowModAdminCommands: true });

    expect(settings.getChannelSettings(OWNER_USER_ID).allowModAdminCommands).toBe(true);
    expect(settings.getBuiltinCommandRequiredRole(OWNER_USER_ID, '!addcommand')).toBe(UserRole.MOD);
    expect(settings.getBuiltinCommandRequiredRole(OWNER_USER_ID, '!allowmodsadmincommands')).toBe(UserRole.BROADCASTER);
    expect(settings.getBuiltinCommandRequiredRole(OWNER_USER_ID, '!help')).toBe(UserRole.BASIC);
    expect(settings.getBuiltinCommandRequiredRole(OWNER_USER_ID, '!unknown')).toBeUndefined();
    expect(settings.getBuiltinCommandRequiredRole(999, '!addcommand')).toBe(UserRole.BROADCASTER);
  });

  it('persists the setting and reloads it into memory', async () => {
    const settings = getBootedRepos().channelSettings;
    await settings.saveChannelSettings(OWNER_USER_ID, { allowModAdminCommands: true });
    await settings.saveChannelSettings(OWNER_USER_ID, { allowModAdminCommands: false });
    await settings.saveChannelSettings(OWNER_USER_ID, { allowModAdminCommands: true });
    expect(await query('SELECT user_id, allow_mod_admin_commands FROM chat_channel_settings')).toEqual([
      { user_id: 1, allow_mod_admin_commands: 1 },
    ]);

    await execute('UPDATE chat_channel_settings SET allow_mod_admin_commands = 0');
    await settings.refreshChannelSettings();
    expect(settings.getChannelSettings(OWNER_USER_ID).allowModAdminCommands).toBe(false);
  });

  it('uses the default for settings the broadcaster never changed', async () => {
    const settings = getBootedRepos().channelSettings;
    await execute('UPDATE chat_channel_settings SET allow_mod_admin_commands = NULL');
    await settings.refreshChannelSettings();
    expect(settings.getChannelSettings(OWNER_USER_ID)).toEqual(DEFAULT_CHANNEL_SETTINGS);
  });

  it('saves only the given settings, goes back to the default with null, and reloads them', async () => {
    const settings = getBootedRepos().channelSettings;
    await settings.saveChannelSettings(OWNER_USER_ID, { aiUrl: 'https://ai.test', aiMemoryMessages: 5 });
    await settings.saveChannelSettings(OWNER_USER_ID, { aiModel: 'Modelo', aiMemoryMessages: null });
    expect(settings.getStoredChannelSettings(OWNER_USER_ID)).toEqual({ aiUrl: 'https://ai.test', aiModel: 'Modelo' });
    expect(settings.getChannelSettings(OWNER_USER_ID)).toEqual({ ...DEFAULT_CHANNEL_SETTINGS, aiUrl: 'https://ai.test', aiModel: 'Modelo' });
    expect(await query('SELECT ai_url, ai_model, ai_memory_messages, ai_trigger FROM chat_channel_settings')).toEqual([
      { ai_url: 'https://ai.test', ai_model: 'Modelo', ai_memory_messages: null, ai_trigger: null },
    ]);

    await execute("UPDATE chat_channel_settings SET ai_trigger = '@ia'");
    await settings.refreshChannelSettings();
    expect(settings.getStoredChannelSettings(OWNER_USER_ID)).toEqual({ aiUrl: 'https://ai.test', aiModel: 'Modelo', aiTrigger: '@ia' });
    await expect(execute('UPDATE chat_channel_settings SET ai_memory_messages = 51')).rejects.toThrow(/CHECK/);
  });

  it('keeps the channel bot and overlay token when the setting changes', async () => {
    const settings = getBootedRepos().channelSettings;
    const before = await query('SELECT c.bot_id, o.token AS overlay_token FROM chat_channel_settings c JOIN overlay o ON o.user_id = c.user_id');
    await settings.saveChannelSettings(OWNER_USER_ID, { allowModAdminCommands: true });
    expect(await query('SELECT c.bot_id, o.token AS overlay_token FROM chat_channel_settings c JOIN overlay o ON o.user_id = c.user_id')).toEqual(before);
  });
});
