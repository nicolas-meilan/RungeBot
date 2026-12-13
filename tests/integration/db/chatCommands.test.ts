import { beforeEach, describe, expect, it } from 'vitest';
import { bootApp, bootSchemaOnly, execute, OWNER_ID, query, getBootedRepos, OWNER_USER_ID, getBootedServices } from '../../helpers/app';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import { getTestDatabase } from '../../setup/testDatabase';
import { isBuiltinChatCommandAlias, normalizeChatCommandDefaultLookup, sanitizeChatCommandDefaultText } from '@runge-bot/core/useCases/commands';

type ChatCommands = import('@runge-bot/core/domain/ports').Repositories['chatCommands'];
let commands: ChatCommands;

beforeEach(async () => {
  ({ chatCommands: commands } = await bootApp());
});

const add = (aliases: string[], response: string, options: { roles?: UserRole[]; sub?: boolean; description?: string } = {}) => (
  getBootedServices().commands.addCommand(OWNER_USER_ID, aliases, { response }, options.description, options.roles, options.sub)
);

describe('runtime initialization', () => {
  it('keeps the seeded broadcaster as the only owner', async () => {
    expect(await query('SELECT twitch_id, twitch_username FROM "user" WHERE id NOT IN (SELECT user_id FROM bot)'))
      .toEqual([{ twitch_id: OWNER_ID, twitch_username: 'streamer' }]);
  });

  it('is shared: calling it again does not run it twice', async () => {
    const first = commands.initializeChatCommandRuntime();
    expect(commands.initializeChatCommandRuntime()).toBe(first);
    await first;
  });

  it('refuses to change commands before it runs', async () => {
    await bootSchemaOnly();
    const fresh = getBootedRepos().chatCommands;
    await expect(fresh.addChatCommand(OWNER_USER_ID, { aliases: ['x'], definition: { response: 'y' }, description: '', allowedRoles: [UserRole.BASIC], isSubcommand: false })).rejects.toThrow('Chat commands have not been initialized.');
    await expect(fresh.removeChatCommand(OWNER_USER_ID, 'x')).rejects.toThrow('have not been initialized');
    await expect(fresh.getChatCommandDefaultValues(1, 'x')).rejects.toThrow('have not been initialized');
  });

  it('loads stored commands into the cache, skipping aliases that became built-in', async () => {
    await add(['saludo', 'hola'], 'Hola!', { roles: [UserRole.VIP, UserRole.SUBSCRIPTOR], description: 'Saluda' });
    await execute(`INSERT INTO chat_command_value (value, description) VALUES ('{"response":"x"}', '')`);
    await execute(`INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (1, 'help', 2)`);

    const { chatCommands: reloaded } = await bootAppKeepingDatabase();
    const command = reloaded.getChatCommand(OWNER_USER_ID, '!HOLA');
    expect(command).toMatchObject({ aliases: ['hola', 'saludo'], allowedRoles: [UserRole.SUBSCRIPTOR, UserRole.VIP], description: 'Saluda' });
    expect(reloaded.getChatCommand(OWNER_USER_ID, '!help')).toBeUndefined();
  });

  it('rejects stored commands with invalid permission data', async () => {
    await execute(`INSERT INTO chat_command_value (value, description, is_subcommand) VALUES ('{"response":"x"}', '', 7)`);
    await execute(`INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (1, 'broken', 1)`);
    await expect(commands.refreshChatCommandCache()).rejects.toThrow('Chat command 1 has invalid permission metadata.');
  });
});

// New repositories over the same database, as a restart would create.
const bootAppKeepingDatabase = async () => {
  const { createRepositories } = await import('@runge-bot/db/repositories');
  const { chatCommands } = createRepositories(getTestDatabase());
  await chatCommands.initializeChatCommandRuntime();
  return { chatCommands };
};

describe('addChatCommand', () => {
  it('stores the command with normalized aliases, sanitized texts, role, and subcommand flag', async () => {
    const command = await getBootedServices().commands.addCommand(
      OWNER_USER_ID,
      ['!Dado', 'roll'],
      { response: '  Sacaste {random=(1,6)}\u0007 ' },
      '  Tira   un dado\u0000 ',
      [UserRole.MOD, 'subscriptor', UserRole.BROADCASTER, UserRole.MOD],
      true,
    );

    expect(command).toMatchObject({
      channelId: OWNER_USER_ID,
      aliases: ['dado', 'roll'],
      definition: { response: 'Sacaste {random=(1,6)}' },
      description: 'Tira un dado',
      allowedRoles: [UserRole.SUBSCRIPTOR, UserRole.MOD],
      isSubcommand: true,
    });
    expect(await query(`SELECT roles.role_key FROM chat_command_role JOIN chat_permission_role AS roles ON roles.id = role_id ORDER BY roles.sort_order`))
      .toEqual([{ role_key: 'subscriptor' }, { role_key: 'mod' }]);
    expect(commands.getChatCommand(OWNER_USER_ID, 'roll')).toBe(command);
    expect(await query('SELECT alias FROM chat_command_alias ORDER BY alias')).toEqual([{ alias: 'dado' }, { alias: 'roll' }]);
  });

  it.each([
    [['bad-alias'], 'The alias "bad-alias" is not valid.'],
    [['canción'], 'The alias "canción" is not valid.'],
    [['año'], 'The alias "año" is not valid.'],
    [[], 'Give unique command aliases.'],
    [['same', '!SAME'], 'Give unique command aliases.'],
    [['help'], 'help is reserved for a built-in command.'],
  ])('rejects the aliases %j', async (aliases, message) => {
    await expect(add(aliases, 'x')).rejects.toThrow(message);
  });

  it('rejects aliases that already belong to a command', async () => {
    await add(['uno'], 'x');
    await expect(add(['dos', 'uno'], 'y')).rejects.toThrow('uno already belongs to a command.');
    expect(commands.getChatCommand(OWNER_USER_ID, 'dos')).toBeUndefined();
  });

  it('validates the definition and the other fields', async () => {
    await expect(add(['x'], '  \u0007 ')).rejects.toThrow('The response cannot be empty.');
    await expect(add(['x'], 'y', { roles: ['ADMIN' as UserRole] })).rejects.toThrow('The permission is not valid.');
    await expect(getBootedServices().commands.addCommand(OWNER_USER_ID, ['x'], { response: '{a}', argumentSeparator: '|' }))
      .rejects.toThrow('Command argument separators require at least two arguments.');
    await expect(getBootedServices().commands.addCommand(OWNER_USER_ID, ['x'], { response: 'y' }, '', [UserRole.BASIC], 'yes' as never))
      .rejects.toThrow('The subcommand flag is not valid.');
  });

  it('does not store / as the separator, since it is the default', async () => {
    const command = await getBootedServices().commands.addCommand(OWNER_USER_ID, ['x'], { response: '{a}', argumentSeparator: '/' });
    expect(command.definition).toEqual({ response: '{a}' });
    expect(commands.getChatCommand(OWNER_USER_ID, 'x')?.definition).toEqual({ response: '{a}' });
  });

  it('runs concurrent changes one after another, so a duplicate alias is still detected', async () => {
    const results = await Promise.allSettled([add(['race'], 'first'), add(['race'], 'second')]);
    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect(await query('SELECT COUNT(*) AS count FROM chat_command_value')).toEqual([{ count: 1 }]);
  });

  it('rolls back when the database fails halfway', async () => {
    await execute(`CREATE TRIGGER fail_alias BEFORE INSERT ON chat_command_alias WHEN NEW.alias = 'second'
      BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
    await expect(add(['first', 'second'], 'x')).rejects.toThrow('forced failure');
    expect(await query('SELECT * FROM chat_command_value')).toEqual([]);
    expect(commands.getChatCommand(OWNER_USER_ID, 'first')).toBeUndefined();
  });
});

describe('listing commands', () => {
  beforeEach(async () => {
    await add(['publico', 'pub'], 'a');
    await add(['vip'], 'b', { roles: [UserRole.VIP] });
    await add(['mods'], 'c', { roles: [UserRole.MOD] });
    await add(['interno'], 'd', { sub: true });
  });

  it('lists every alias of the visible commands for a role, without subcommands', () => {
    expect(commands.getChatCommandAliases(OWNER_USER_ID).sort()).toEqual(['!mods', '!pub', '!publico', '!vip']);
    expect(commands.getChatCommandAliases(OWNER_USER_ID, UserRole.BASIC).sort()).toEqual(['!pub', '!publico']);
    expect(commands.getChatCommandAliases(OWNER_USER_ID, UserRole.VIP).sort()).toEqual(['!pub', '!publico', '!vip']);
    expect(commands.getChatCommandAliases(OWNER_USER_ID, UserRole.MOD).sort()).toEqual(['!mods', '!pub', '!publico']);
    expect(commands.getChatCommandAliases(999)).toEqual([]);
  });

  it('lists subcommands separately', () => {
    expect(commands.getChatSubcommandAliases(OWNER_USER_ID)).toEqual(['!interno']);
  });

  it('lists each command once', () => {
    expect(commands.getChatCommands(OWNER_USER_ID).map(({ aliases }) => aliases)).toEqual([['publico', 'pub'], ['vip'], ['mods']]);
  });

  it('finds commands with or without !, ignoring case, and rejects invalid aliases', () => {
    expect(commands.getChatCommand(OWNER_USER_ID, ' !PUB ')?.aliases).toContain('pub');
    expect(commands.getChatCommand(OWNER_USER_ID, '!pu b')).toBeUndefined();
    expect(isBuiltinChatCommandAlias('addcommand')).toBe(true);
    expect(isBuiltinChatCommandAlias('pub')).toBe(false);
  });
});

describe('updating and removing', () => {
  it('updates the description', async () => {
    await add(['a', 'b'], 'x');
    const updated = await getBootedServices().commands.updateDescription(OWNER_USER_ID, '!B', '  Nueva   Descripción ');
    expect(updated.description).toBe('Nueva Descripción');
    expect(commands.getChatCommand(OWNER_USER_ID, 'a')?.description).toBe('Nueva Descripción');
    expect(await query('SELECT description FROM chat_command_value')).toEqual([{ description: 'Nueva Descripción' }]);
    await expect(getBootedServices().commands.updateDescription(OWNER_USER_ID, '!nope', 'x')).rejects.toThrow('Command !nope not found.');
    await expect(getBootedServices().commands.updateDescription(OWNER_USER_ID, '!a', ' \u0000 ')).rejects.toThrow('The description cannot be empty.');
  });

  it('removes one alias and keeps the command while it has others', async () => {
    await add(['a', 'b'], 'x');
    await expect(getBootedServices().commands.removeCommand(OWNER_USER_ID, '!A')).resolves.toEqual({ alias: 'a', valueDeleted: false });
    expect(commands.getChatCommand(OWNER_USER_ID, 'a')).toBeUndefined();
    expect(commands.getChatCommand(OWNER_USER_ID, 'b')?.aliases).toEqual(['b']);

    await expect(getBootedServices().commands.removeCommand(OWNER_USER_ID, 'b')).resolves.toEqual({ alias: 'b', valueDeleted: true });
    expect(await query('SELECT * FROM chat_command_value')).toEqual([]);
  });

  it('reports unknown aliases and protects built-in commands', async () => {
    await expect(getBootedServices().commands.removeCommand(OWNER_USER_ID, 'ghost')).resolves.toBeUndefined();
    await expect(getBootedServices().commands.removeCommand(OWNER_USER_ID, '!help')).rejects.toThrow('help is a built-in command and cannot be removed.');
    await expect(getBootedServices().commands.removeCommand(OWNER_USER_ID, 'bad alias')).rejects.toThrow('is not valid');
    await expect(getBootedServices().commands.removeCommand(999, 'x')).resolves.toBeUndefined();
  });
});

describe('default values', () => {
  it('stores a single response per lookup key, normalizing the key', async () => {
    const command = await add(['rango'], 'Rango de {player}');
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'rango', '$result', '  RUNGE  Kutta ', { $result: ' Inmortal   3 ' });

    await expect(commands.getChatCommandDefaultValues(command.id, 'runge kutta')).resolves.toEqual({ body: {}, result: 'Inmortal 3' });
    await expect(commands.getChatCommandDefaultValues(command.id, 'otro')).resolves.toBeUndefined();
    await expect(commands.getChatCommandDefaultValues(command.id, '   ')).resolves.toBeUndefined();
  });

  it('stores body field values and replaces them on conflict', async () => {
    const command = await getBootedServices().commands.addCommand(OWNER_USER_ID, ['rank'], {
      response: 'ok',
      request: { method: 'POST', url: 'https://api.example.com/rank', headers: {}, body: { name: '{name}', region: '{region}' }, error: 'e' },
    });
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'rank', 'region', 'runge', { region: 'las', tags: ['a', 'b'] });
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'rank', 'region', 'runge', { region: 'na' });
    await expect(commands.getChatCommandDefaultValues(command.id, 'RUNGE')).resolves.toEqual({ body: { region: 'na' } });
  });

  it('stores VOID_ARGUMENTS with one value per required argument', async () => {
    const command = await add(['dos'], '{a} y {b}');
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'dos', '$arguments', 'VOID_ARGUMENTS', { b: 'B', a: 'A' });
    await expect(commands.getChatCommandDefaultValues(command.id, 'void_arguments')).resolves.toEqual({ body: {}, arguments: { a: 'A', b: 'B' } });

    await expect(getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'dos', '$arguments', 'VOID_ARGUMENTS', { a: 'A' }))
      .rejects.toThrow('VOID_ARGUMENTS needs one value for each required argument');
    await expect(getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'dos', '$arguments', 'other', { a: 'A', b: 'B' }))
      .rejects.toThrow('Argument values are only saved with VOID_ARGUMENTS.');
  });

  it('validates defaults', async () => {
    await add(['x'], '{a}');
    const addDefault = (field: string, lookup: string, values: Record<string, string | string[]>) => (
      getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'x', field, lookup, values)
    );
    await expect(getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'nope', 'a', 'k', { a: 'v' })).rejects.toThrow('Command nope not found.');
    await expect(addDefault('1bad', 'k', { a: 'v' })).rejects.toThrow('The default value field is not valid.');
    await expect(addDefault('a', '   ', { a: 'v' })).rejects.toThrow('The lookup key must have between 1 and 500 characters.');
    await expect(addDefault('$result', 'k', { other: 'v' })).rejects.toThrow('Single-argument commands need a single response value.');
    await expect(addDefault('$result', 'k', { $result: ' ' })).rejects.toThrow('The default response must have between 1 and 500');
    await expect(addDefault('a', 'k', { $result: 'v' })).rejects.toThrow('The internal response field is reserved.');
    await expect(addDefault('a', 'k', { a: ['ok', ' '] })).rejects.toThrow('Default values must have between 1 and 500 characters.');
    await expect(addDefault('a', 'k', { a: 'x'.repeat(501) })).rejects.toThrow('between 1 and 500');
    await expect(addDefault('a', 'k', { a: [] })).rejects.toThrow('Default value arrays cannot be empty.');
    await expect(addDefault('a', 'k', { a: 5 as never })).rejects.toThrow('Default values must be text.');
    await expect(addDefault('a', 'k', {})).rejects.toThrow('Add at least one default value.');
  });

  it('removes defaults by command, field, or lookup key', async () => {
    await add(['x'], '{a}');
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'x', 'a', 'k1', { a: '1' });
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'x', 'a', 'k2', { a: '2' });
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'x', 'b', 'k1', { b: '3' });

    await expect(getBootedServices().commands.removeDefaultValues(OWNER_USER_ID, 'x', 'a', 'K1')).resolves.toBe(1);
    await expect(getBootedServices().commands.removeDefaultValues(OWNER_USER_ID, 'x', 'b')).resolves.toBe(1);
    await expect(getBootedServices().commands.removeDefaultValues(OWNER_USER_ID, 'x')).resolves.toBe(1);
    await expect(getBootedServices().commands.removeDefaultValues(OWNER_USER_ID, 'x')).resolves.toBe(0);
    await expect(getBootedServices().commands.removeDefaultValues(OWNER_USER_ID, 'x', undefined, '  ')).rejects.toThrow('The lookup key is not valid.');
    await expect(getBootedServices().commands.removeDefaultValues(OWNER_USER_ID, 'nope')).rejects.toThrow('Command nope not found.');
  });

  it('removes the defaults together with the command', async () => {
    await add(['x'], '{a}');
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'x', 'a', 'k', { a: '1' });
    await getBootedServices().commands.removeCommand(OWNER_USER_ID, 'x');
    expect(await query('SELECT * FROM chat_command_default_value')).toEqual([]);
  });

  it('reports corrupted default data', async () => {
    const command = await add(['x'], '{a}');
    await execute('INSERT INTO chat_command_default_value VALUES (?, ?, ?, ?)', [command.id, 'bad', 'a', '{oops']);
    await execute('INSERT INTO chat_command_default_value VALUES (?, ?, ?, ?)', [command.id, 'list', 'a', '[1]']);
    await execute('INSERT INTO chat_command_default_value VALUES (?, ?, ?, ?)', [command.id, 'num', 'a', '{"a":1}']);
    await execute('INSERT INTO chat_command_default_value VALUES (?, ?, ?, ?)', [command.id, 'res', '$result', '{"$result":1}']);
    await execute('INSERT INTO chat_command_default_value VALUES (?, ?, ?, ?)', [command.id, 'arg', '$arguments', '{"a":[1]}']);
    await expect(commands.getChatCommandDefaultValues(command.id, 'bad')).rejects.toThrow('has invalid default-value JSON.');
    await expect(commands.getChatCommandDefaultValues(command.id, 'list')).rejects.toThrow('has invalid default-value data.');
    await expect(commands.getChatCommandDefaultValues(command.id, 'num')).rejects.toThrow('has an invalid default for "a".');
    await expect(commands.getChatCommandDefaultValues(command.id, 'res')).rejects.toThrow('has an invalid default response.');
    await expect(commands.getChatCommandDefaultValues(command.id, 'arg')).rejects.toThrow('has an invalid argument default for "a".');
  });

  it('normalizes default text', () => {
    expect(sanitizeChatCommandDefaultText('  a \u0007  b  ')).toBe('a b');
    expect(normalizeChatCommandDefaultLookup(' RUNGE  Kutta ')).toBe('runge kutta');
  });
});
