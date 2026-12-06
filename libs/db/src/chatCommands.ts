import { getAdminCommands, getInfoCommands } from '@twitch-bot/core/configuration/builtinCommands';
import { UserRole } from '@twitch-bot/core/actions/userRoles';
import { getBuiltinCommandRoleGroups, type DbCommandPermissionRepository } from './commandPermissions';
import {
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  ChatCommand,
  ChatCommandDefaultValueEntry,
  ChatCommandDefaultValues,
  ChatCommandError,
  NewChatCommand,
  RemoveChatCommandResult,
} from '@twitch-bot/core/domain/commands';
import { isBuiltinChatCommandAlias, normalizeChatCommandDefaultLookup } from '@twitch-bot/core/useCases/commands';
import type { ChannelSettingsRepository, ChatCommandRepository } from '@twitch-bot/core/domain/ports';
import { parseChatCommandDefinition } from '@twitch-bot/core/services/chatCommandExecutor';
import type { Database } from './database';

type AliasRow = {
  alias: string;
  command_value_id: number;
  user_id: number;
  value: string;
  description: string;
  required_role: string;
  is_subcommand: number;
};

const cacheKey = (channelId: number, alias: string): string => `${channelId}:${alias}`;

const commandAlias = (alias: string): string | undefined => {
  const formatted = alias.trim().toLowerCase();
  const normalized = formatted.replace(/^!/, '');
  return /^[a-z0-9]+$/.test(normalized) ? normalized : undefined;
};

const getBuiltinCommandPermissionSeeds = (): Array<{ alias: string; requiredRole: UserRole }> => {
  const permissions = new Map<string, UserRole>();
  const commandGroups: Record<string, readonly string[]> = {
    info: getInfoCommands(),
    admin: getAdminCommands(),
  };
  for (const { group, requiredRole } of getBuiltinCommandRoleGroups()) {
    const aliases = commandGroups[group];
    if (!aliases) throw new Error(`Unknown built-in command group "${group}".`);
    for (const alias of aliases) {
      const normalizedAlias = alias.trim().toLowerCase().replace(/^!/, '');
      if (!permissions.has(normalizedAlias)) permissions.set(normalizedAlias, requiredRole);
    }
  }
  return [...permissions].map(([alias, requiredRole]) => ({ alias, requiredRole }));
};

export const createChatCommandRepository = (db: Database, { channelSettings, permissions }: {
  channelSettings: ChannelSettingsRepository;
  permissions: DbCommandPermissionRepository;
}): ChatCommandRepository => {
  const { kysely } = db;

  const commandByUserAndAlias = new Map<string, ChatCommand>();

  let initialization: Promise<void> | undefined;

  let permissionInitialization: Promise<void> | undefined;

  let mutationQueue = Promise.resolve();

  const initializeChatCommandPermissions = (): Promise<void> => {
    permissionInitialization ||= (async () => {
      await db.transaction((trx) => permissions.initializeCommandPermissions(getBuiltinCommandPermissionSeeds(), trx));
    })();
    return permissionInitialization;
  };

  const refreshChatCommandCache = async (): Promise<void> => {
    const rows: AliasRow[] = await kysely.selectFrom('chat_command_alias as aliases')
      .innerJoin('chat_command_value as values_table', 'values_table.id', 'aliases.chat_command_value_id')
      .innerJoin('chat_permission_role as permission_role', 'permission_role.id', 'values_table.required_role_id')
      .select([
        'aliases.user_id', 'aliases.alias',
        'aliases.chat_command_value_id as command_value_id',
        'values_table.value', 'values_table.description',
        'permission_role.role_key as required_role', 'values_table.is_subcommand',
      ])
      .orderBy('aliases.alias')
      .execute();
    const commandsById = new Map<string, ChatCommand>();

    for (const row of rows) {
      const requiredRole = permissions.parseCommandPermissionRole(row.required_role);
      if (
        !requiredRole
        || (row.is_subcommand !== 0 && row.is_subcommand !== 1)
      ) {
        throw new Error(`Chat command ${row.command_value_id} has invalid permission metadata.`);
      }
      if (isBuiltinChatCommandAlias(row.alias)) continue;
      const key = `${row.user_id}:${row.command_value_id}`;
      const command = commandsById.get(key) || {
        id: row.command_value_id,
        channelId: row.user_id,
        aliases: [],
        definition: parseChatCommandDefinition(row.value),
        description: row.description,
        requiredRole,
        isSubcommand: row.is_subcommand === 1,
      };
      command.aliases.push(row.alias);
      commandsById.set(key, command);
    }

    commandByUserAndAlias.clear();
    for (const command of commandsById.values()) {
      command.aliases.forEach((alias) => commandByUserAndAlias.set(cacheKey(command.channelId, alias), command));
    }
  };

  const initializeRuntime = async (): Promise<void> => {
    await initializeChatCommandPermissions();
    await refreshChatCommandCache();
    await channelSettings.refreshChannelSettings();
  };

  const initializeChatCommandRuntime = (): Promise<void> => {
    initialization ||= initializeRuntime();
    return initialization;
  };

  const getChatCommand = (channelId: number, alias: string): ChatCommand | undefined => {
    const normalizedAlias = commandAlias(alias);
    return normalizedAlias
      ? commandByUserAndAlias.get(cacheKey(channelId, normalizedAlias))
      : undefined;
  };

  const requireInitialization = async (): Promise<void> => {
    if (!initialization) throw new Error('Chat commands have not been initialized.');
    await initialization;
  };

  const saveChatCommandDefaultValue = async (
    commandId: number,
    targetField: string,
    lookupValue: string,
    values: Record<string, string | string[]>,
  ): Promise<void> => {
    await requireInitialization();
    await kysely.insertInto('chat_command_default_value')
      .values({ chat_command_value_id: commandId, lookup_value: lookupValue, target_field: targetField, values_json: JSON.stringify(values) })
      .onConflict((conflict) => conflict.columns(['chat_command_value_id', 'lookup_value', 'target_field'])
        .doUpdateSet((eb) => ({ values_json: eb.ref('excluded.values_json') })))
      .execute();
  };

  const getChatCommandDefaultValues = async (
    commandValueId: number,
    rawLookupValue: string,
  ): Promise<ChatCommandDefaultValues | undefined> => {
    if (!initialization) throw new Error('Chat commands have not been initialized.');
    await initialization;

    const lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
    if (!lookupValue) return undefined;
    const rows = await kysely.selectFrom('chat_command_default_value')
      .select(['target_field', 'values_json'])
      .where('chat_command_value_id', '=', commandValueId)
      .where('lookup_value', '=', lookupValue)
      .orderBy('target_field')
      .execute();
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
      if (row.target_field === CHAT_COMMAND_DEFAULT_RESULT_FIELD) {
        const result = values[CHAT_COMMAND_DEFAULT_RESULT_FIELD];
        if (typeof result !== 'string') {
          throw new Error(`Chat command ${commandValueId} has an invalid default response.`);
        }
        defaults.result = result;
        continue;
      }
      if (row.target_field === CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD) {
        defaults.arguments = {};
        for (const [field, value] of Object.entries(values)) {
          if (typeof value !== 'string') {
            throw new Error(`Chat command ${commandValueId} has an invalid argument default for "${field}".`);
          }
          defaults.arguments[field] = value;
        }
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

  const removeChatCommandDefaultValues = async (
    commandId: number,
    { targetField, lookupValue }: { targetField?: string; lookupValue?: string },
  ): Promise<number> => {
    await requireInitialization();
    let deletion = kysely.deleteFrom('chat_command_default_value').where('chat_command_value_id', '=', commandId);
    if (targetField !== undefined) deletion = deletion.where('target_field', '=', targetField);
    if (lookupValue !== undefined) deletion = deletion.where('lookup_value', '=', lookupValue);
    const { numDeletedRows } = await deletion.executeTakeFirst();
    return Number(numDeletedRows);
  };

  const getChatCommandAliases = (channelId: number, viewerRole?: UserRole): string[] => (
    [...new Set(
      [...new Map(
        [...commandByUserAndAlias.values()]
          .filter((command) => (
            command.channelId === channelId
            && !command.isSubcommand
            && (!viewerRole || permissions.getAllowedViewerRoles(command.requiredRole).has(viewerRole))
          ))
          .map((command) => [command.id, command]),
      ).values()]
        .flatMap((command) => command.aliases),
    )].map((alias) => `!${alias}`)
  );

  const getChatSubcommandAliases = (channelId: number): string[] => (
    [...commandByUserAndAlias.values()]
      .filter((command) => command.channelId === channelId && command.isSubcommand)
      .flatMap((command) => command.aliases)
      .filter((alias, index, aliases) => aliases.indexOf(alias) === index)
      .map((alias) => `!${alias}`)
  );

  const getChatCommands = (channelId: number, { includeSubcommands = false } = {}): ChatCommand[] => (
    [...new Map(
      [...commandByUserAndAlias.values()]
        .filter((command) => command.channelId === channelId && (includeSubcommands || !command.isSubcommand))
        .map((command) => [command.id, command]),
    ).values()]
  );

  const withMutationLock = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = mutationQueue.then(operation);
    mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  };

  const addChatCommand = (channelId: number, newCommand: NewChatCommand): Promise<ChatCommand> => withMutationLock(async () => {
    await requireInitialization();
    const { aliases, definition, description, requiredRole, isSubcommand } = newCommand;
    const requiredRoleId = permissions.getCommandPermissionRoleId(requiredRole);
    const existingAlias = aliases.find((alias) => commandByUserAndAlias.has(cacheKey(channelId, alias)));
    if (existingAlias) throw new ChatCommandError(`${existingAlias} already belongs to a command.`);

    const command: ChatCommand = await db.transaction(async (trx) => {
      const inserted = await trx.insertInto('chat_command_value')
        .values({
          value: JSON.stringify(definition),
          description,
          required_role_id: requiredRoleId,
          is_subcommand: Number(isSubcommand),
        })
        .executeTakeFirstOrThrow();
      const id = Number(inserted.insertId);
      await trx.insertInto('chat_command_alias')
        .values(aliases.map((alias) => ({ user_id: channelId, alias, chat_command_value_id: id })))
        .execute();
      return { id, channelId, aliases: [...aliases], definition, description, requiredRole, isSubcommand };
    });

    aliases.forEach((alias) => commandByUserAndAlias.set(cacheKey(channelId, alias), command));
    return command;
  });

  const updateChatCommand = (channelId: number, commandId: number, changes: NewChatCommand): Promise<ChatCommand> => withMutationLock(async () => {
    await requireInitialization();
    const command = [...commandByUserAndAlias.values()].find(({ id }) => id === commandId);
    if (!command || command.channelId !== channelId) throw new ChatCommandError(`Command ${commandId} not found.`);
    const { aliases, definition, description, requiredRole, isSubcommand } = changes;
    const takenAlias = aliases.find((alias) => {
      const owner = commandByUserAndAlias.get(cacheKey(channelId, alias));
      return owner !== undefined && owner.id !== commandId;
    });
    if (takenAlias) throw new ChatCommandError(`${takenAlias} already belongs to a command.`);
    const requiredRoleId = permissions.getCommandPermissionRoleId(requiredRole);

    await db.transaction(async (trx) => {
      await trx.updateTable('chat_command_value')
        .set({ value: JSON.stringify(definition), description, required_role_id: requiredRoleId, is_subcommand: Number(isSubcommand) })
        .where('id', '=', commandId)
        .execute();
      // Only the aliases that go or come change: the ones that stay keep their row, and with it their order in exports.
      const removed = command.aliases.filter((alias) => !aliases.includes(alias));
      const added = aliases.filter((alias) => !command.aliases.includes(alias));
      if (removed.length) {
        await trx.deleteFrom('chat_command_alias')
          .where('chat_command_value_id', '=', commandId)
          .where('alias', 'in', removed)
          .execute();
      }
      if (added.length) {
        await trx.insertInto('chat_command_alias')
          .values(added.map((alias) => ({ user_id: channelId, alias, chat_command_value_id: commandId })))
          .execute();
      }
    });

    command.aliases.forEach((alias) => commandByUserAndAlias.delete(cacheKey(channelId, alias)));
    Object.assign(command, { aliases: [...aliases], definition, description, requiredRole, isSubcommand });
    aliases.forEach((alias) => commandByUserAndAlias.set(cacheKey(channelId, alias), command));
    return command;
  });

  const getChatCommandDefaults = async (commandId: number): Promise<ChatCommandDefaultValueEntry[]> => {
    await requireInitialization();
    const rows = await kysely.selectFrom('chat_command_default_value')
      .select(['target_field', 'lookup_value', 'values_json'])
      .where('chat_command_value_id', '=', commandId)
      .orderBy('target_field')
      .orderBy('lookup_value')
      .execute();
    return rows.map((row) => ({
      targetField: row.target_field,
      lookupValue: row.lookup_value,
      values: JSON.parse(row.values_json) as Record<string, string | string[]>,
    }));
  };

  const updateChatCommandDescription = (commandId: number, description: string): Promise<ChatCommand> => withMutationLock(async () => {
    await requireInitialization();
    const command = [...commandByUserAndAlias.values()].find(({ id }) => id === commandId);
    if (!command) throw new ChatCommandError(`Command ${commandId} not found.`);
    await kysely.updateTable('chat_command_value').set({ description }).where('id', '=', commandId).execute();
    command.description = description;
    return command;
  });

  const removeChatCommand = (
    channelId: number,
    alias: string,
  ): Promise<RemoveChatCommandResult | undefined> => withMutationLock(async () => {
    await requireInitialization();
    const valueDeleted = await db.transaction(async (trx) => {
      const existing = await trx.selectFrom('chat_command_alias')
        .select('chat_command_value_id')
        .where('user_id', '=', channelId)
        .where('alias', '=', alias)
        .executeTakeFirst();
      if (!existing) return undefined;

      const valueId = existing.chat_command_value_id;
      await trx.deleteFrom('chat_command_alias').where('user_id', '=', channelId).where('alias', '=', alias).execute();
      const { numDeletedRows } = await trx.deleteFrom('chat_command_value')
        .where('id', '=', valueId)
        .where(({ not, exists, selectFrom }) => not(exists(
          selectFrom('chat_command_alias').select('chat_command_value_id').where('chat_command_value_id', '=', valueId),
        )))
        .executeTakeFirst();
      return numDeletedRows > 0;
    });
    if (valueDeleted === undefined) return undefined;

    const cachedCommand = commandByUserAndAlias.get(cacheKey(channelId, alias));
    if (cachedCommand) {
      cachedCommand.aliases = cachedCommand.aliases.filter((cachedAlias) => cachedAlias !== alias);
      commandByUserAndAlias.delete(cacheKey(channelId, alias));
    }

    return { alias, valueDeleted };
  });

  return {
    initializeChatCommandPermissions,
    refreshChatCommandCache,
    initializeChatCommandRuntime,
    getChatCommand,
    getChatCommandDefaultValues,
    getChatCommandAliases,
    getChatSubcommandAliases,
    getChatCommands,
    addChatCommand,
    updateChatCommand,
    updateChatCommandDescription,
    removeChatCommand,
    saveChatCommandDefaultValue,
    removeChatCommandDefaultValues,
    getChatCommandDefaults,
  };
};
