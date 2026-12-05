import { getAdminCommands, getBuiltinCommands, getInfoCommands } from '../configuration/builtinCommands';
import { UserRole } from '../actions/userRoles';
import { getBuiltinCommandRoleGroups, type DbCommandPermissionRepository } from './commandPermissions';
import {
  CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD,
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP,
  ChatCommand,
  ChatCommandDefaultValues,
  ChatCommandError,
  RemoveChatCommandResult,
} from '../domain/commands';
import type { ChannelSettingsRepository, ChatCommandRepository } from '../domain/ports';
import {
  ChatCommandDefinition,
  getChatCommandPositionalArgumentNames,
  parseChatCommandDefinition,
  validateChatCommandDefinition,
} from '../services/chatCommandExecutor';
import { sanitizeChatMessageText } from '../utils/chatMessage';
import type { Database } from './database';

const DEFAULT_VALUE_RESULT_FIELD = CHAT_COMMAND_DEFAULT_RESULT_FIELD;

const DEFAULT_ARGUMENTS_FIELD = CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD;

type AliasRow = {
  alias: string;
  command_value_id: number;
  user_id: number;
  value: string;
  description: string;
  required_role: string;
  is_subcommand: number;
};

const reservedAliases = new Set(getBuiltinCommands().map((alias) => alias.trim().toLowerCase().replace(/^!/, '')));

export const isBuiltinChatCommandAlias = (alias: string): boolean => reservedAliases.has(alias);

const cacheKey = (channelId: number, alias: string): string => `${channelId}:${alias}`;

const normalizeAlias = (alias: string): string => {
  const normalized = alias.trim().toLowerCase().replace(/^!/, '');
  if (!/^[a-z0-9]+$/.test(normalized)) {
    throw new ChatCommandError(`The alias "${alias}" is not valid.`);
  }
  return normalized;
};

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

export const sanitizeChatCommandDefaultText = (value: string): string => sanitizeChatMessageText(value)
  .replace(/\s+/g, ' ')
  .trim();

export const normalizeChatCommandDefaultLookup = (value: string): string =>
  sanitizeChatCommandDefaultText(value).toLowerCase();

const normalizeDefaultTargetField = (rawTargetField: string): string => {
  const targetField = normalizeChatCommandDefaultLookup(rawTargetField);
  if (
    targetField !== DEFAULT_VALUE_RESULT_FIELD
    && targetField !== DEFAULT_ARGUMENTS_FIELD
    && !/^[a-z][a-z0-9_]*$/.test(targetField)
  ) {
    throw new ChatCommandError('The default value field is not valid.');
  }
  return targetField;
};

const normalizeDefaultValues = (
  values: Record<string, string | string[]>,
): Record<string, string | string[]> => {
  const entries = Object.entries(values).map(([rawField, rawValue]) => {
    const field = normalizeDefaultTargetField(rawField);
    if (field === DEFAULT_VALUE_RESULT_FIELD) {
      throw new ChatCommandError('The internal response field is reserved.');
    }
    const normalizeValue = (value: unknown): string => {
      if (typeof value !== 'string') {
        throw new ChatCommandError('Default values must be text.');
      }
      const sanitized = sanitizeChatMessageText(value).trim();
      const normalized = sanitizeChatCommandDefaultText(sanitized);
      if (!normalized || normalized.length > 500) {
        throw new ChatCommandError('Default values must have between 1 and 500 characters.');
      }
      return normalized;
    };
    const rawValues = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (rawValues.some((value) => typeof value !== 'string')) {
      throw new ChatCommandError('Default values must be text.');
    }
    const sanitizedInput = rawValues.map((value) => sanitizeChatMessageText(value).trim());
    if (sanitizedInput.some((value) => !value)) {
      throw new ChatCommandError('Default values must have between 1 and 500 characters.');
    }
    const value = Array.isArray(rawValue)
      ? sanitizedInput.map(normalizeValue)
      : normalizeValue(sanitizedInput[0]);
    if (Array.isArray(value) && value.length === 0) {
      throw new ChatCommandError('Default value arrays cannot be empty.');
    }
    return [field, value] as const;
  });
  if (entries.length === 0) throw new ChatCommandError('Add at least one default value.');
  return Object.fromEntries(entries);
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
      if (reservedAliases.has(row.alias)) continue;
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

  const addChatCommandDefaultValue = (
    channelId: number,
    rawAlias: string,
    rawTargetField: string,
    rawLookupValue: string,
    rawValues: Record<string, string | string[]>,
  ): Promise<void> => withMutationLock(async () => {
    if (!initialization) throw new Error('Chat commands have not been initialized.');
    await initialization;

    const command = getChatCommand(channelId, rawAlias);
    if (!command) throw new ChatCommandError(`Command ${rawAlias} not found.`);
    const targetField = normalizeDefaultTargetField(rawTargetField);
    const lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
    if (!lookupValue || lookupValue.length > 500) {
      throw new ChatCommandError('The lookup key must have between 1 and 500 characters.');
    }
    let values: Record<string, string | string[]>;
    if (targetField === DEFAULT_VALUE_RESULT_FIELD) {
      const result = rawValues[DEFAULT_VALUE_RESULT_FIELD];
      if (typeof result !== 'string') {
        throw new ChatCommandError('Single-argument commands need a single response value.');
      }
      const normalizedResult = sanitizeChatCommandDefaultText(result);
      if (!normalizedResult || normalizedResult.length > 500) {
        throw new ChatCommandError('The default response must have between 1 and 500 characters.');
      }
      values = { [DEFAULT_VALUE_RESULT_FIELD]: normalizedResult };
    } else if (targetField === DEFAULT_ARGUMENTS_FIELD) {
      if (lookupValue !== CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP) {
        throw new ChatCommandError('Argument values are only saved with VOID_ARGUMENTS.');
      }
      const requiredArguments = getChatCommandPositionalArgumentNames(command.definition);
      const normalizedValues = normalizeDefaultValues(rawValues);
      if (
        requiredArguments.length === 0
        || requiredArguments.length !== Object.keys(normalizedValues).length
        || requiredArguments.some((name) => (
          typeof normalizedValues[name] !== 'string'
        ))
      ) {
        throw new ChatCommandError('VOID_ARGUMENTS needs one value for each required argument, in the command order.');
      }
      values = Object.fromEntries(requiredArguments.map((name) => [name, normalizedValues[name]]));
    } else {
      values = normalizeDefaultValues(rawValues);
    }

    await kysely.insertInto('chat_command_default_value')
      .values({ chat_command_value_id: command.id, lookup_value: lookupValue, target_field: targetField, values_json: JSON.stringify(values) })
      .onConflict((conflict) => conflict.columns(['chat_command_value_id', 'lookup_value', 'target_field'])
        .doUpdateSet((eb) => ({ values_json: eb.ref('excluded.values_json') })))
      .execute();
  });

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
      if (row.target_field === DEFAULT_VALUE_RESULT_FIELD) {
        const result = values[DEFAULT_VALUE_RESULT_FIELD];
        if (typeof result !== 'string') {
          throw new Error(`Chat command ${commandValueId} has an invalid default response.`);
        }
        defaults.result = result;
        continue;
      }
      if (row.target_field === DEFAULT_ARGUMENTS_FIELD) {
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

  const removeChatCommandDefaultValue = (
    channelId: number,
    rawAlias: string,
    rawTargetField?: string,
    rawLookupValue?: string,
  ): Promise<number> => withMutationLock(async () => {
    if (!initialization) throw new Error('Chat commands have not been initialized.');
    await initialization;

    const command = getChatCommand(channelId, rawAlias);
    if (!command) throw new ChatCommandError(`Command ${rawAlias} not found.`);
    let deletion = kysely.deleteFrom('chat_command_default_value').where('chat_command_value_id', '=', command.id);
    if (rawTargetField) {
      deletion = deletion.where('target_field', '=', normalizeDefaultTargetField(rawTargetField));
    }
    if (rawLookupValue !== undefined) {
      const lookupValue = normalizeChatCommandDefaultLookup(rawLookupValue);
      if (!lookupValue) throw new ChatCommandError('The lookup key is not valid.');
      deletion = deletion.where('lookup_value', '=', lookupValue);
    }
    const { numDeletedRows } = await deletion.executeTakeFirst();
    return Number(numDeletedRows);
  });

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

  const getChatCommands = (channelId: number): ChatCommand[] => (
    [...new Map(
      [...commandByUserAndAlias.values()]
        .filter((command) => command.channelId === channelId && !command.isSubcommand)
        .map((command) => [command.id, command]),
    ).values()]
  );

  const withMutationLock = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = mutationQueue.then(operation);
    mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  };

  const addChatCommand = (
    channelId: number,
    rawAliases: string[],
    definition: ChatCommandDefinition,
    description = '',
    requiredRole: UserRole = UserRole.BASIC,
    isSubcommand = false,
  ): Promise<ChatCommand> => withMutationLock(async () => {
    if (!initialization) throw new Error('Chat commands have not been initialized.');
    await initialization;

    const aliases = rawAliases.map(normalizeAlias);
    if (!permissions.isCommandPermissionRole(requiredRole)) {
      throw new ChatCommandError('The permission is not valid.');
    }
    const requiredRoleId = permissions.getCommandPermissionRoleId(requiredRole);
    if (typeof isSubcommand !== 'boolean') {
      throw new ChatCommandError('The subcommand flag is not valid.');
    }
    const normalizedDefinition: ChatCommandDefinition = {
      ...definition,
      response: sanitizeChatMessageText(definition.response).trim(),
    };
    try {
      validateChatCommandDefinition(normalizedDefinition);
    } catch (error) {
      throw new ChatCommandError(error instanceof Error ? error.message : 'Invalid command definition.');
    }
    const normalizedDescription = sanitizeChatMessageText(description).replace(/\s+/g, ' ').trim();
    if (aliases.length === 0 || new Set(aliases).size !== aliases.length) {
      throw new ChatCommandError('Give unique command aliases.');
    }
    if (!normalizedDefinition.response) throw new ChatCommandError('The response cannot be empty.');

    const reservedAlias = aliases.find((alias) => reservedAliases.has(alias));
    if (reservedAlias) throw new ChatCommandError(`${reservedAlias} is reserved for a built-in command.`);

    const existingAlias = aliases.find((alias) => commandByUserAndAlias.has(cacheKey(channelId, alias)));
    if (existingAlias) throw new ChatCommandError(`${existingAlias} already belongs to a command.`);

    const command: ChatCommand = await db.transaction(async (trx) => {
      const inserted = await trx.insertInto('chat_command_value')
        .values({
          value: JSON.stringify(normalizedDefinition),
          description: normalizedDescription,
          required_role_id: requiredRoleId,
          is_subcommand: Number(isSubcommand),
        })
        .executeTakeFirstOrThrow();
      const id = Number(inserted.insertId);
      await trx.insertInto('chat_command_alias')
        .values(aliases.map((alias) => ({ user_id: channelId, alias, chat_command_value_id: id })))
        .execute();
      return {
        id,
        channelId,
        aliases,
        definition: normalizedDefinition,
        description: normalizedDescription,
        requiredRole,
        isSubcommand,
      };
    });

    aliases.forEach((alias) => commandByUserAndAlias.set(cacheKey(channelId, alias), command));
    return command;
  });

  const updateChatCommandDescription = (
    channelId: number,
    rawAlias: string,
    description: string,
  ): Promise<ChatCommand> => withMutationLock(async () => {
    if (!initialization) throw new Error('Chat commands have not been initialized.');
    await initialization;

    const command = getChatCommand(channelId, rawAlias);
    if (!command) throw new ChatCommandError(`Command ${rawAlias} not found.`);
    const normalizedDescription = sanitizeChatMessageText(description).replace(/\s+/g, ' ').trim();
    if (!normalizedDescription) throw new ChatCommandError('The description cannot be empty.');

    await kysely.updateTable('chat_command_value').set({ description: normalizedDescription }).where('id', '=', command.id).execute();
    command.description = normalizedDescription;
    return command;
  });

  const removeChatCommand = (
    channelId: number,
    rawAlias: string,
  ): Promise<RemoveChatCommandResult | undefined> => withMutationLock(async () => {
    if (!initialization) throw new Error('Chat commands have not been initialized.');
    await initialization;

    const alias = normalizeAlias(rawAlias);
    if (reservedAliases.has(alias)) {
      throw new ChatCommandError(`${alias} is a built-in command and cannot be removed.`);
    }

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
    addChatCommandDefaultValue,
    getChatCommandDefaultValues,
    removeChatCommandDefaultValue,
    getChatCommandAliases,
    getChatSubcommandAliases,
    getChatCommands,
    addChatCommand,
    updateChatCommandDescription,
    removeChatCommand,
  };
};
