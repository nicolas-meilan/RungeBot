import fs from 'fs';
import type { UserRole } from '../actions/userRoles';
import { getAssetPath } from '../config/paths';
import type { Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

type PermissionRoleSeed = {
  key: PermissionRoleKey;
  description: string;
  aliases: string[];
  access: PermissionRoleKey[];
};

type PermissionRoleKey = 'BASIC' | 'SUBSCRIPTOR' | 'VIP' | 'MOD' | 'BOT' | 'BROADCASTER';

type BuiltinCommandRoleGroupKey = 'info' | 'admin';

export type BuiltinCommandRoleGroup = {
  group: BuiltinCommandRoleGroupKey;
  requiredRole: UserRole;
};

export type BuiltinCommandPermission = {
  alias: string;
  requiredRole: UserRole;
};

type PermissionSeedData = {
  roles: PermissionRoleSeed[];
  builtinCommandRoleGroups: BuiltinCommandRoleGroup[];
};

const PERMISSION_ROLE_KEYS: PermissionRoleKey[] = [
  'BASIC',
  'SUBSCRIPTOR',
  'VIP',
  'MOD',
  'BOT',
  'BROADCASTER',
];

const BUILTIN_COMMAND_GROUP_KEYS: BuiltinCommandRoleGroupKey[] = ['info', 'admin'];

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const parsePermissionRoleKey = (value: unknown): PermissionRoleKey => {
  if (typeof value !== 'string') throw new Error('Permission seed role keys must be strings.');
  const key = value.toUpperCase();
  if (!PERMISSION_ROLE_KEYS.includes(key as PermissionRoleKey)) {
    throw new Error(`Unsupported permission role "${value}" in seed file.`);
  }
  return key as PermissionRoleKey;
};

let permissionSeedData: PermissionSeedData | undefined;

const loadPermissionSeedData = (): PermissionSeedData => {
  if (permissionSeedData) return permissionSeedData;
  const seedPath = getAssetPath('data', 'command-permissions.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!isRecord(parsed) || !Array.isArray(parsed.roles) || !Array.isArray(parsed.builtinCommandRoleGroups)) {
    throw new Error('Command permission seed file must contain roles and built-in command role groups.');
  }

  const roles = parsed.roles.map((entry): PermissionRoleSeed => {
    if (
      !isRecord(entry)
      || typeof entry.description !== 'string'
      || !Array.isArray(entry.aliases)
      || entry.aliases.some((alias) => typeof alias !== 'string')
      || !Array.isArray(entry.access)
    ) {
      throw new Error('Invalid permission role in seed file.');
    }
    return {
      key: parsePermissionRoleKey(entry.key),
      description: entry.description,
      aliases: entry.aliases as string[],
      access: entry.access.map(parsePermissionRoleKey),
    };
  });
  const builtinCommandRoleGroups = parsed.builtinCommandRoleGroups.map((entry): BuiltinCommandRoleGroup => {
    if (!isRecord(entry) || typeof entry.group !== 'string') {
      throw new Error('Invalid built-in command role group in seed file.');
    }
    const group = entry.group.toLowerCase();
    if (!BUILTIN_COMMAND_GROUP_KEYS.includes(group as BuiltinCommandRoleGroupKey)) {
      throw new Error(`Unknown built-in command role group "${entry.group}".`);
    }
    return {
      group: group as BuiltinCommandRoleGroupKey,
      requiredRole: parsePermissionRoleKey(entry.requiredRole) as UserRole,
    };
  });
  permissionSeedData = { roles, builtinCommandRoleGroups };
  return permissionSeedData;
};

export const getBuiltinCommandRoleGroups = (): BuiltinCommandRoleGroup[] => (
  loadPermissionSeedData().builtinCommandRoleGroups
);

/** Permission roles and built-in command roles, kept in memory after initializeCommandPermissions. */
export interface CommandPermissionRepository {
  /** Seeds the roles and built-in command roles and loads them. `query` runs it inside a transaction (Database.transaction). */
  initializeCommandPermissions: (builtinCommands: BuiltinCommandPermission[], query?: Kysely<Tables>) => Promise<void>;
  getCommandPermissionRoleId: (role: UserRole) => number;
  parseCommandPermissionRole: (value: string) => UserRole | undefined;
  isCommandPermissionRole: (value: string) => value is UserRole;
  getBuiltinCommandRole: (alias: string) => UserRole | undefined;
  getCommandPermissionDescription: (role: UserRole) => string;
  getAllowedViewerRoles: (requiredRole: UserRole) => ReadonlySet<UserRole>;
  roleHasCommandAccess: (viewerRole: UserRole, requiredRole: UserRole) => boolean;
  areCommandRolesCompatible: (parentRole: UserRole, referencedRole: UserRole) => boolean;
}

export const createCommandPermissionRepository = (db: Database): CommandPermissionRepository => {
  const { kysely } = db;

  const countRows = async (query: Kysely<Tables>, table: 'chat_permission_role_alias' | 'chat_permission_access'): Promise<number> => (
    (await query.selectFrom(table).select((eb) => eb.fn.countAll<number>().as('count')).executeTakeFirstOrThrow()).count
  );

  const roleIdByRole = new Map<UserRole, number>();

  const roleByKey = new Map<string, UserRole>();

  const roleByAlias = new Map<string, UserRole>();

  const allowedViewerRolesByRequiredRole = new Map<UserRole, Set<UserRole>>();

  const descriptionByRole = new Map<UserRole, string>();

  const builtinRoleByAlias = new Map<string, UserRole>();

  let initialized = false;

  const normalizeAlias = (value: string): string => value
    .trim()
    .toLowerCase()
    .replace(/^!/, '');

  const initializeCommandPermissions = async (
    builtinCommands: BuiltinCommandPermission[],
    query: Kysely<Tables> = kysely,
  ): Promise<void> => {
    const { roles: permissionRoleSeeds } = loadPermissionSeedData();
    for (const [index, role] of permissionRoleSeeds.entries()) {
      const roleKey = role.key.toLowerCase();
      await query.insertInto('chat_permission_role')
        .values({ role_key: roleKey, description: role.description.toLowerCase(), sort_order: index })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }

    const roleRows = await query.selectFrom('chat_permission_role').select(['id', 'role_key', 'description']).orderBy('sort_order').execute();
    const roleIdByKey = new Map(roleRows.map(({ id, role_key }) => [role_key, id]));
    const shouldSeedAliases = await countRows(query, 'chat_permission_role_alias') === 0;
    const shouldSeedAccess = await countRows(query, 'chat_permission_access') === 0;

    for (const role of permissionRoleSeeds) {
      const roleId = roleIdByKey.get(role.key.toLowerCase());
      if (roleId === undefined) throw new Error(`Permission role "${role.key}" is not initialized.`);
      if (shouldSeedAliases) {
        for (const alias of role.aliases) {
          await query.insertInto('chat_permission_role_alias')
            .values({ alias: normalizeAlias(alias), role_id: roleId })
            .onConflict((conflict) => conflict.doNothing())
            .execute();
        }
      }
      if (shouldSeedAccess) {
        for (const viewerRole of role.access) {
          const viewerRoleId = roleIdByKey.get(viewerRole.toLowerCase());
          if (viewerRoleId === undefined) throw new Error(`Permission role "${viewerRole}" is not initialized.`);
          await query.insertInto('chat_permission_access')
            .values({ required_role_id: roleId, viewer_role_id: viewerRoleId })
            .onConflict((conflict) => conflict.doNothing())
            .execute();
        }
      }
    }

    // The table mirrors the built-in commands in code, so renamed or deleted commands are removed.
    const builtinAliases = builtinCommands.map(({ alias }) => normalizeAlias(alias));
    await query.deleteFrom('chat_builtin_command_permission').where('alias', 'not in', builtinAliases).execute();
    for (const { alias: rawAlias, requiredRole } of builtinCommands) {
      const roleId = roleIdByKey.get(requiredRole.toLowerCase());
      if (roleId === undefined) throw new Error(`Permission role "${requiredRole}" is not initialized.`);
      await query.insertInto('chat_builtin_command_permission')
        .values({ alias: normalizeAlias(rawAlias), required_role_id: roleId })
        .onConflict((conflict) => conflict.column('alias').doUpdateSet((eb) => ({ required_role_id: eb.ref('excluded.required_role_id') })))
        .execute();
    }

    const aliasRows = await query.selectFrom('chat_permission_role_alias as aliases')
      .innerJoin('chat_permission_role as roles', 'roles.id', 'aliases.role_id')
      .select(['aliases.alias', 'roles.role_key'])
      .execute();
    const accessRows = await query.selectFrom('chat_permission_access as permissions')
      .innerJoin('chat_permission_role as required_role', 'required_role.id', 'permissions.required_role_id')
      .innerJoin('chat_permission_role as viewer_role', 'viewer_role.id', 'permissions.viewer_role_id')
      .select(['required_role.role_key as required_role', 'viewer_role.role_key as viewer_role'])
      .execute();
    const builtinRows = await query.selectFrom('chat_builtin_command_permission as commands')
      .innerJoin('chat_permission_role as roles', 'roles.id', 'commands.required_role_id')
      .select(['commands.alias', 'roles.role_key'])
      .execute();

    roleIdByRole.clear();
    roleByKey.clear();
    roleByAlias.clear();
    allowedViewerRolesByRequiredRole.clear();
    descriptionByRole.clear();
    builtinRoleByAlias.clear();

    for (const row of roleRows) {
      const roleKey = row.role_key.toUpperCase() as PermissionRoleKey;
      if (!permissionRoleSeeds.some((seed) => seed.key === roleKey)) {
        throw new Error(`Unsupported permission role "${row.role_key}" in database.`);
      }
      const role = roleKey as UserRole;
      roleIdByRole.set(role, row.id);
      roleByKey.set(row.role_key, role);
      descriptionByRole.set(role, row.description);
      allowedViewerRolesByRequiredRole.set(role, new Set());
    }
    for (const { alias, role_key } of aliasRows) {
      const role = roleByKey.get(role_key);
      if (!role) throw new Error(`Permission alias "${alias}" references an unknown role.`);
      roleByAlias.set(alias, role);
    }
    for (const { required_role, viewer_role } of accessRows) {
      const requiredRole = roleByKey.get(required_role);
      const viewerRole = roleByKey.get(viewer_role);
      if (!requiredRole || !viewerRole) {
        throw new Error('Permission access table references an unknown role.');
      }
      allowedViewerRolesByRequiredRole.get(requiredRole)!.add(viewerRole);
    }
    for (const { alias, role_key } of builtinRows) {
      const role = roleByKey.get(role_key);
      if (!role) throw new Error(`Built-in command "${alias}" references an unknown role.`);
      builtinRoleByAlias.set(alias, role);
    }
    initialized = true;
  };

  const ensureInitialized = (): void => {
    if (!initialized) throw new Error('Command permissions have not been initialized.');
  };

  const getCommandPermissionRoleId = (role: UserRole): number => {
    ensureInitialized();
    const roleId = roleIdByRole.get(role);
    if (roleId === undefined) throw new Error(`Permission role "${role}" is not registered.`);
    return roleId;
  };

  const parseCommandPermissionRole = (value: string): UserRole | undefined => {
    ensureInitialized();
    return roleByAlias.get(normalizeAlias(value));
  };

  const isCommandPermissionRole = (value: string): value is UserRole => {
    ensureInitialized();
    return roleByKey.has(value.toLowerCase());
  };

  const getBuiltinCommandRole = (alias: string): UserRole | undefined => {
    ensureInitialized();
    return builtinRoleByAlias.get(normalizeAlias(alias));
  };

  const getCommandPermissionDescription = (role: UserRole): string => {
    ensureInitialized();
    const description = descriptionByRole.get(role);
    if (!description) throw new Error(`Permission role "${role}" is not registered.`);
    return description;
  };

  const getAllowedViewerRoles = (requiredRole: UserRole): ReadonlySet<UserRole> => {
    ensureInitialized();
    const roles = allowedViewerRolesByRequiredRole.get(requiredRole);
    if (!roles) throw new Error(`Permission role "${requiredRole}" is not registered.`);
    return roles;
  };

  const roleHasCommandAccess = (viewerRole: UserRole, requiredRole: UserRole): boolean => (
    getAllowedViewerRoles(requiredRole).has(viewerRole)
  );

  const areCommandRolesCompatible = (
    parentRole: UserRole,
    referencedRole: UserRole,
  ): boolean => {
    const parentAllowedRoles = getAllowedViewerRoles(parentRole);
    const referencedAllowedRoles = getAllowedViewerRoles(referencedRole);
    return [...parentAllowedRoles].every((viewerRole) => referencedAllowedRoles.has(viewerRole));
  };

  return {
    initializeCommandPermissions,
    getCommandPermissionRoleId,
    parseCommandPermissionRole,
    isCommandPermissionRole,
    getBuiltinCommandRole,
    getCommandPermissionDescription,
    getAllowedViewerRoles,
    roleHasCommandAccess,
    areCommandRolesCompatible,
  };
};
