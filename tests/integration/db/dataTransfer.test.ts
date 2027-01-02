import { beforeEach, describe, expect, it } from 'vitest';
import { bootApp, execute, OWNER_ID, query, getBootedRepos, getBootedServices } from '../../helpers/app';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import { DEFAULT_TEXT_STYLE } from '@runge-bot/contracts/overlayText';

type Transfer = import('@runge-bot/core/domain/ports').Repositories['dataTransfer'];
let transfer: Transfer;
let userId: number;

beforeEach(async () => {
  await bootApp();
  transfer = getBootedRepos().dataTransfer;
  userId = (await query<{ id: number }>('SELECT id FROM "user" WHERE twitch_id = ?', [OWNER_ID]))[0].id;
});

const sampleData = () => ({
  settings: { allowModAdminCommands: true },
  commands: [
    {
      aliases: ['!Rango', 'rank'],
      description: '  Muestra   el rango ',
      requiredRole: 'moderador',
      definition: { response: 'Rango de {player}: {region}' },
      defaults: [
        { targetField: '$result', lookupValues: ['Runge', ' RUNGE '], values: { $result: 'Inmortal' } as Record<string, string> },
      ],
    },
    {
      aliases: ['dos'],
      isSubcommand: true,
      definition: { response: '{a} y {b}' },
      defaults: [{ targetField: '$arguments', lookupValues: ['VOID_ARGUMENTS'], values: { a: 'A', b: 'B' } as Record<string, string> }],
    },
  ],
  reactions: [{ phrases: [' Hola ', 'BUENAS   noches'], action: ' ¡Hola! ', cooldownSeconds: 60 }],
  events: [{ sourceType: 'eventsub', eventKey: ' OnSub ', action: 'Gracias!', description: 'sub' }],
  timers: [{ name: 'Follow Me', intervalMinutes: 15, action: 'Seguime' }],
  lists: [{
    name: 'cola de juego',
    isAvailable: false,
    expireAfterMinutes: 60,
    onExpire: ' Chau {ITEM.value} ',
    items: [{ key: 'a', value: 'Ana', timestamp: 1_700_000_000_000 }, { key: 'b', value: 'Beto' }],
  }],
});

describe('parseExportedData', () => {
  it('reads the roles of each command, each on its own', () => {
    const parsed = getBootedServices().channels.parseExportedData({
      commands: [
        { aliases: ['a'], allowedRoles: ['vip', 'SUB', 'streamer'], definition: { response: 'x' } },
        { aliases: ['b'], allowedRoles: [], definition: { response: 'x' } },
        { aliases: ['c'], definition: { response: 'x' } },
      ],
    });
    expect(parsed.commands.map(({ allowedRoles }) => allowedRoles)).toEqual([[UserRole.SUBSCRIPTOR, UserRole.VIP], [], [UserRole.BASIC]]);
    expect(() => getBootedServices().channels.parseExportedData({ commands: [{ aliases: ['a'], allowedRoles: 'vip', definition: { response: 'x' } }] }))
      .toThrow('Command !a: allowedRoles must be an array.');
  });

  it('normalizes a valid file', () => {
    const parsed = getBootedServices().channels.parseExportedData(sampleData());
    expect(parsed.settings).toEqual({ allowModAdminCommands: true });
    expect(parsed.commands[0]).toEqual({
      aliases: ['rango', 'rank'],
      description: 'Muestra el rango',
      // An older export: its single role becomes that role alone.
      allowedRoles: [UserRole.MOD],
      isSubcommand: false,
      definition: { response: 'Rango de {player}: {region}' },
      defaults: [{ targetField: '$result', lookupValues: ['runge'], values: { $result: 'Inmortal' } as Record<string, string> }],
    });
    expect(parsed.reactions).toEqual([{ phrases: ['hola', 'buenas noches'], action: '¡Hola!', description: '', cooldownSeconds: 60 }]);
    expect(parsed.events).toEqual([{ sourceType: 'eventsub', eventKey: 'onsub', action: 'Gracias!', description: 'sub' }]);
    expect(parsed.timers).toEqual([{ name: 'follow_me', intervalMinutes: 15, minChatLines: 0, action: 'Seguime', description: '' }]);
    expect(parsed.lists[0]).toEqual({
      name: 'cola_de_juego',
      isAvailable: false,
      expireAfterMinutes: 60,
      onExpire: 'Chau {ITEM.value}',
      items: [{ key: 'a', value: 'Ana', timestamp: 1_700_000_000_000 }, { key: 'b', value: 'Beto' }],
    });
  });

  it('accepts missing sections', () => {
    // The prefix that older versions exported no longer exists.
    expect(getBootedServices().channels.parseExportedData({ settings: { commandPrefix: '?', allowModPanel: true } }).settings).toEqual({ allowModPanel: true });
    expect(getBootedServices().channels.parseExportedData({})).toEqual({ settings: undefined, commands: [], reactions: [], events: [], timers: [], lists: [] });
  });

  it.each([
    [[], 'The file must contain a JSON object.'],
    [{ users: [] }, 'Unknown section "users".'],
    [{ commands: {} }, '"commands" must be an array.'],
    [{ settings: [] }, '"settings" must be an object.'],
    [{ settings: { other: true } }, 'Unknown setting "other".'],
    [{ settings: { allowModAdminCommands: 'yes' } }, 'allowModAdminCommands must be true or false.'],
    [{ settings: { aiUrl: 'ftp://ai.test' } }, 'aiUrl must be an http or https URL.'],
    [{ settings: { aiUrl: '' } }, 'aiUrl must have between 1 and 500 characters.'],
    [{ settings: { aiMemoryMessages: 0 } }, 'aiMemoryMessages must be a whole number between 1 and 50.'],
    [{ settings: { aiMemoryMessages: '4' } }, 'aiMemoryMessages must be a whole number between 1 and 50.'],
    [{ settings: { aiTrigger: '!ia' } }, 'aiTrigger cannot start with !, which starts the commands.'],
    [{ settings: { aiTrigger: 'hey bot' } }, 'aiTrigger cannot contain spaces.'],
    [{ commands: [{ aliases: [] }] }, 'Commands require an aliases array.'],
    [{ commands: [{ aliases: ['bad alias'], definition: { response: 'x' } }] }, 'Invalid command alias "bad alias".'],
    [{ commands: [{ aliases: ['!help'], definition: { response: 'x' } }] }, '!help is a built-in command.'],
    [{ commands: [{ aliases: ['a'], definition: { response: 'x' } }, { aliases: ['A'], definition: { response: 'y' } }] }, 'Command !a: !a is repeated.'],
    [{ commands: [{ aliases: ['a'], requiredRole: 'admin', definition: { response: 'x' } }] }, 'Command !a: Unknown permission "admin".'],
    [{ commands: [{ aliases: ['a'], description: 5, definition: { response: 'x' } }] }, 'Command !a: description must be text.'],
    [{ commands: [{ aliases: ['a'], isSubcommand: 'no', definition: { response: 'x' } }] }, 'isSubcommand must be a boolean.'],
    [{ commands: [{ aliases: ['a'], definition: { text: 'x' } }] }, 'Command !a: Command definition requires a response'],
    [{ commands: [{ aliases: ['a'], definition: { response: '{x}' }, defaults: [{ targetField: 'x', lookupValues: [], values: {} }] }] }, 'Default values require targetField, lookupValues, and values.'],
    [{ commands: [{ aliases: ['a'], definition: { response: '{x}' }, defaults: [{ targetField: '1x', lookupValues: ['k'], values: {} }] }] }, 'Invalid default target field "1x".'],
    [{ commands: [{ aliases: ['a'], definition: { response: '{x}' }, defaults: [{ targetField: 'x', lookupValues: ['k'], values: { x: 1 } }] }] }, 'Default values must be strings.'],
    [{ commands: [{ aliases: ['a'], definition: { response: '{x}' }, defaults: [{ targetField: 'x', lookupValues: ['k'], values: { x: 'a', X: 'b' } }] }] }, 'Invalid default field "X".'],
    [{ commands: [{ aliases: ['a'], definition: { response: '{x} {y}' }, defaults: [{ targetField: '$arguments', lookupValues: ['VOID_ARGUMENTS'], values: { x: '1' } }] }] }, 'Argument defaults must use VOID_ARGUMENTS'],
    [{ commands: [{ aliases: ['a'], definition: { response: '{x}' }, defaults: [{ targetField: '$result', lookupValues: ['k'], values: { x: '1' } }] }] }, 'Result defaults require one string result value.'],
    [{ reactions: {} }, '"reactions" must be an array.'],
    [{ reactions: [{ phrases: 'hola', action: 'a' }] }, 'Reactions require phrases (an array of texts) and action.'],
    [{ reactions: [{ phrases: ['hola'] }] }, 'Reactions require phrases (an array of texts) and action.'],
    [{ reactions: [{ phrases: ['hola', '!Hola'], action: 'a' }] }, '"!hola" is written like a command: remove the symbol at the start.'],
    [{ reactions: [{ phrases: [], action: 'a' }] }, 'A reaction needs between 1 and 20 phrases.'],
    [{ reactions: [{ phrases: ['hola'], action: ' ' }] }, 'The reaction action must have between 1 and 4000 characters.'],
    [{ reactions: [{ phrases: ['hola'], action: 'a', cooldownSeconds: 0 }] }, 'The reaction wait must be whole seconds between 5 and 86400.'],
    [{ reactions: [{ phrases: ['qué'], action: 'a' }, { phrases: ['QUE'], action: 'b' }] }, 'The phrase "que" belongs to two reactions.'],
    [{ events: [{ sourceType: 'chat', eventKey: 'k', action: 'a' }] }, 'Events require sourceType (eventsub or powerup), eventKey, and action.'],
    [{ events: [{ sourceType: 'eventsub', eventKey: 'k', action: ' ' }] }, 'Event "k" exceeds the allowed lengths.'],
    [{ events: [{ sourceType: 'eventsub', eventKey: 'K', action: 'a' }, { sourceType: 'eventsub', eventKey: 'k', action: 'b' }] }, 'Event "k" is repeated.'],
    [{ timers: [{ name: 't', intervalMinutes: '5', action: 'a' }] }, 'Timers require name, intervalMinutes, and action.'],
    [{ timers: [{ name: 't', intervalMinutes: 0, action: 'a' }] }, 'The timer minutes must be a whole number'],
    [{ timers: [{ name: 't', intervalMinutes: 5, action: 'a' }, { name: 'T', intervalMinutes: 5, action: 'b' }] }, 'Timer "t" is repeated.'],
    [{ lists: [{ name: 'q' }] }, 'Lists require a name and an items array.'],
    [{ lists: [{ name: '__proto__', items: [] }] }, 'Invalid list name "__proto__".'],
    [{ lists: [{ name: 'q', items: [] }, { name: 'q', items: [] }] }, 'List "q" is repeated.'],
    [{ lists: [{ name: 'q', isAvailable: 1, items: [] }] }, 'isAvailable of list "q" must be a boolean.'],
    [{ lists: [{ name: 'q', expireAfterMinutes: 0, items: [] }] }, 'expireAfterMinutes of list "q" must be a whole number'],
    [{ lists: [{ name: 'q', onExpire: 'x', items: [] }] }, 'onExpire of list "q" requires expireAfterMinutes.'],
    [{ lists: [{ name: 'q', items: [{ key: 'a', value: 1, timestamp: -1 }] }] }, 'must be milliseconds since 1970'],
    [{ lists: [{ name: 'q', items: [{ key: 'a', value: 1 }, { key: 'a', value: 2 }] }] }, 'Key "a" is repeated in list "q".'],
    [{ lists: [{ name: 'q', items: ['not an object'] }] }, 'Each list item must be a JSON object.'],
  ])('rejects %j', (data, message) => {
    expect(() => getBootedServices().channels.parseExportedData(data)).toThrow(message);
  });

  it('accepts a blank list expiration action as no action', () => {
    expect(getBootedServices().channels.parseExportedData({
      lists: [{ name: 'jugadores', expireAfterMinutes: 1440, onExpire: '', items: [] }],
    }).lists).toEqual([{
      name: 'jugadores', isAvailable: true, expireAfterMinutes: 1440, items: [],
    }]);
  });
});

describe('import and export', () => {
  it('leaves out the Discord channel of commands and events, both ways', async () => {
    const parsed = getBootedServices().channels.parseExportedData({
      commands: [{ aliases: ['clips'], definition: { response: 'hi', discord: { message: 'look', channelId: 7, channelName: '#clips' } } }],
      events: [{ sourceType: 'eventsub', eventKey: 'onraid', action: 'hey', discord: { message: 'raid', channelId: 7 } }],
    });
    expect([parsed.commands[0]!.definition.discord, parsed.events[0]!.discord]).toEqual([{ message: 'look', channelName: 'clips' }, { message: 'raid' }]);
    await transfer.importUserData(userId, parsed, false);
    // As the panel stores them, with the channel chosen.
    await execute('UPDATE chat_command_value SET value = ?', [JSON.stringify({ response: 'hi', discord: { message: 'look', channelId: 7 } })]);
    await execute('UPDATE chat_event SET discord = ?', [JSON.stringify({ channelId: 7, channelName: 'avisos' })]);
    const exported = await transfer.exportUserData(userId);
    // An ID that no channel has says nothing; a name travels as it is.
    expect([exported.commands[0]!.definition.discord, exported.events[0]!.discord]).toEqual([{ message: 'look' }, { channelName: 'avisos' }]);

    const clips = await getBootedRepos().discord.addChannel(userId, 'clips', 'https://discord.com/api/webhooks/1/token');
    await execute('UPDATE chat_command_value SET value = ?', [JSON.stringify({ response: 'hi', discord: { channelId: clips.id } })]);
    expect((await transfer.exportUserData(userId)).commands[0]!.definition.discord).toEqual({ channelName: 'clips' });
  });

  it('imports a file into an empty account and exports the same data back', async () => {
    const summary = await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    expect(summary).toEqual({
      settings: { added: 1, skipped: 0 },
      commands: { added: 2, skipped: 0 },
      reactions: { added: 1, skipped: 0 },
      events: { added: 1, skipped: 0 },
      timers: { added: 1, skipped: 0 },
      lists: { added: 1, skipped: 0 },
      overlay: { added: 0, skipped: 0 },
      music: { added: 0, skipped: 0 },
    });

    const exported = await transfer.exportUserData(userId);
    expect(exported).toEqual({
      settings: { allowModAdminCommands: true },
      commands: [
        {
          aliases: ['!rango', '!rank'],
          description: 'Muestra el rango',
          allowedRoles: [UserRole.MOD],
          definition: { response: 'Rango de {player}: {region}' },
          defaults: [{ targetField: '$result', lookupValues: ['runge'], values: { $result: 'Inmortal' } as Record<string, string> }],
        },
        {
          aliases: ['!dos'],
          description: '',
          isSubcommand: true,
          definition: { response: '{a} y {b}' },
          defaults: [{ targetField: '$arguments', lookupValues: ['void_arguments'], values: { a: 'A', b: 'B' } as Record<string, string> }],
        },
      ],
      reactions: [{ phrases: ['hola', 'buenas noches'], action: '¡Hola!', description: '', cooldownSeconds: 60 }],
      events: [{ sourceType: 'eventsub', eventKey: 'onsub', action: 'Gracias!', description: 'sub' }],
      timers: [{ name: 'follow_me', intervalMinutes: 15, minChatLines: 0, action: 'Seguime', description: '' }],
      lists: [{
        name: 'cola_de_juego',
        isAvailable: false,
        expireAfterMinutes: 60,
        onExpire: 'Chau {ITEM.value}',
        items: [
          { key: 'a', value: 'Ana', timestamp: 1_700_000_000_000 },
          { key: 'b', value: 'Beto', timestamp: expect.any(Number) },
        ],
      }],
    });

    expect(() => getBootedServices().channels.parseExportedData(JSON.parse(JSON.stringify(exported)))).not.toThrow();
  });

  it('keeps the order of the aliases that stay when a command is replaced', async () => {
    const commands = getBootedServices().commands;
    await commands.addCommand(userId, ['zeta', 'alfa', 'medio'], { response: 'Hola' });
    await commands.updateCommand(userId, 'zeta', { aliases: ['alfa', 'medio', 'nuevo', 'zeta'], definition: { response: 'Chau' } });
    await commands.updateCommand(userId, 'alfa', { aliases: ['nuevo', 'alfa', 'zeta'], definition: { response: 'Chau' } });
    expect((await transfer.exportUserData(userId)).commands).toEqual([
      expect.objectContaining({ aliases: ['!zeta', '!alfa', '!nuevo'], definition: { response: 'Chau' } }),
    ]);
  });

  it('groups lookup keys that share the same values when exporting defaults', async () => {
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData({
      commands: [{
        aliases: ['x'],
        definition: { response: '{p}' },
        defaults: [{ targetField: '$result', lookupValues: ['a', 'b'], values: { $result: 'same' } }],
      }],
    }), false);
    const [command] = (await transfer.exportUserData(userId)).commands;
    expect(command.defaults).toEqual([{ targetField: '$result', lookupValues: ['a', 'b'], values: { $result: 'same' } }]);
  });

  it('without force, keeps existing data and only adds what is missing', async () => {
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    await execute("UPDATE chat_timer SET action = 'edited locally'");

    const second = sampleData();
    second.settings.allowModAdminCommands = false;
    second.commands[0].definition.response = 'This change is not applied without replaceCommands.';
    second.commands[0].defaults.push({ targetField: '$result', lookupValues: ['nuevo'], values: { $result: 'Hierro' } });
    second.lists[0].items.push({ key: 'c', value: 'Caro' });
    const summary = await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(second), false);

    expect(summary).toEqual({
      settings: { added: 0, skipped: 1 },
      commands: { added: 0, skipped: 2 },
      reactions: { added: 0, skipped: 1 },
      events: { added: 0, skipped: 1 },
      timers: { added: 0, skipped: 1 },
      lists: { added: 0, skipped: 1 },
      overlay: { added: 0, skipped: 0 },
      music: { added: 0, skipped: 0 },
    });
    const exported = await transfer.exportUserData(userId);
    expect(exported.settings).toEqual({ allowModAdminCommands: true });
    expect(exported.commands[0].definition.response).toBe('Rango de {player}: {region}');
    expect(exported.timers[0].action).toBe('edited locally');
    expect(exported.commands[0].defaults?.map(({ lookupValues }) => lookupValues)).toEqual([['runge'], ['nuevo']]);
    expect(exported.lists[0].items.map(({ key }) => key)).toEqual(['a', 'b', 'c']);
  });

  it('replaces only matching commands and preserves all channel data omitted from a command export', async () => {
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    const commandFile = getBootedServices().channels.parseExportedData({
      commands: [{
        aliases: ['rango', 'rank'],
        description: 'New range command',
        requiredRole: 'VIP',
        definition: { response: 'New: {player}' },
        defaults: [{ targetField: '$result', lookupValues: ['runge'], values: { $result: 'Legend' } }],
      }],
      events: [], timers: [], lists: [],
    });

    const summary = await transfer.importUserData(userId, commandFile, true, true);

    expect(summary.commands).toEqual({ added: 0, skipped: 0, replaced: 1 });
    const exported = await transfer.exportUserData(userId);
    expect(exported.reactions).toHaveLength(1);
    expect(exported.commands).toHaveLength(2);
    expect(exported.commands[0]).toEqual({
      aliases: ['!rango', '!rank'],
      description: 'New range command',
      allowedRoles: [UserRole.VIP],
      definition: { response: 'New: {player}' },
      defaults: [{ targetField: '$result', lookupValues: ['runge'], values: { $result: 'Legend' } }],
    });
    expect(exported.commands[1].aliases).toEqual(['!dos']);
    expect(exported.settings).toEqual({ allowModAdminCommands: true });
    expect(exported.events).toHaveLength(1);
    expect(exported.timers).toHaveLength(1);
    expect(exported.lists).toHaveLength(1);
  });

  it('with force, replaces the account data with the file', async () => {
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    const summary = await transfer.importUserData(userId, getBootedServices().channels.parseExportedData({
      commands: [{ aliases: ['solo'], definition: { response: 'único' } }],
    }), true);

    expect(summary.commands).toEqual({ added: 1, skipped: 0 });
    const exported = await transfer.exportUserData(userId);
    expect(exported).toEqual({
      commands: [{ aliases: ['!solo'], description: '', definition: { response: 'único' } }],
      reactions: [],
      events: [],
      timers: [],
      lists: [],
    });
    expect(await query('SELECT * FROM chat_command_default_value')).toEqual([]);
  });

  it('exports only the settings the channel changed, and imports each one only where the channel uses the default', async () => {
    await getBootedServices().channelSettings.setSetting(userId, 'aiUrl', ' http://localhost:1234/ ');
    await getBootedServices().channelSettings.setSetting(userId, 'aiMemoryMessages', '6');
    expect((await transfer.exportUserData(userId)).settings).toEqual({ aiUrl: 'http://localhost:1234/', aiMemoryMessages: 6 });

    const summary = await transfer.importUserData(userId, getBootedServices().channels.parseExportedData({
      settings: { aiUrl: 'https://other.test', aiModel: 'Modelo', aiTrigger: '@ia' },
    }), false);
    expect(summary.settings).toEqual({ added: 1, skipped: 0 });
    expect((await transfer.exportUserData(userId)).settings).toEqual({
      aiUrl: 'http://localhost:1234/', aiModel: 'Modelo', aiMemoryMessages: 6, aiTrigger: '@ia',
    });

    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData({ settings: { aiUrl: 'https://other.test' } }), true);
    expect((await transfer.exportUserData(userId)).settings).toEqual({ aiUrl: 'https://other.test' });
  });

  it('keeps the channel bot and overlay token, with and without force', async () => {
    const channel = () => query('SELECT c.bot_id, o.token AS overlay_token FROM chat_channel_settings c JOIN overlay o ON o.user_id = c.user_id WHERE c.user_id = ?', [userId]);
    const before = await channel();
    expect(before).toEqual([{ bot_id: expect.any(Number), overlay_token: expect.any(String) }]);

    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), true);
    expect(await channel()).toEqual(before);
  });

  it('creates the channel row with an overlay token when the account has none', async () => {
    await execute('DELETE FROM chat_channel_settings');
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    expect(await query('SELECT c.bot_id, o.token AS overlay_token, c.allow_mod_admin_commands FROM chat_channel_settings c JOIN overlay o ON o.user_id = c.user_id'))
      .toEqual([{ bot_id: null, overlay_token: expect.stringMatching(/^[\w-]{43}$/), allow_mod_admin_commands: 1 }]);
  });

  const commandIds = async () => Object.fromEntries((await query<{ alias: string; id: number }>(
    'SELECT alias, chat_command_value_id AS id FROM chat_command_alias WHERE user_id = ?', [userId],
  )).map(({ alias, id }) => [alias, id]));
  const textElement = [{ type: 'text', durationSeconds: 5, config: { content: [[{ text: 'hola' }]], style: { ...DEFAULT_TEXT_STYLE } } }];

  it('with force, keeps the ID of each command named by the first alias of the file, and drops the rest with their triggers', async () => {
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    await getBootedRepos().chatCommands.refreshChatCommandCache();
    const before = await commandIds();
    await getBootedServices().overlay.saveTrigger(userId, { sourceType: 'command', commandId: before.dos! }, true, textElement);

    const next = sampleData();
    next.commands = [{ ...next.commands[0]!, aliases: ['rango', 'nuevoalias'] }, { aliases: ['otro'], definition: { response: 'Otro' }, defaults: [] } as never];
    const summary = await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(next), true);

    const after = await commandIds();
    expect(after).toEqual({ rango: before.rango, nuevoalias: before.rango, otro: expect.any(Number) });
    expect(summary.commands).toMatchObject({ replaced: 1, added: 1 });
    expect(await query('SELECT * FROM overlay_trigger')).toEqual([]);
  });

  it('removes the overlay trigger of a command with the command, so a later command inherits nothing', async () => {
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    await getBootedRepos().chatCommands.refreshChatCommandCache();
    const { dos } = await commandIds();
    await getBootedServices().overlay.saveTrigger(userId, { sourceType: 'command', commandId: dos! }, true, textElement);
    await getBootedServices().commands.removeCommand(userId, '!dos');
    expect(await query('SELECT * FROM overlay_trigger')).toEqual([]);
    expect(await query('SELECT * FROM overlay_element')).toEqual([]);

    await getBootedServices().commands.addCommand(userId, ['tres'], { response: 'tres' });
    expect(await getBootedServices().overlay.listTriggers(userId)).toEqual([]);
  });

  it('exports the overlay by command alias and file hash, and imports it back', async () => {
    await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false);
    await getBootedRepos().chatCommands.refreshChatCommandCache();
    const { rango } = await commandIds();
    const asset = await getBootedRepos().overlay.addAsset(userId, {
      originalName: 'alerta.png', mediaType: 'image/png', sizeBytes: 10, sha256: 'a'.repeat(64), storageKey: '00000000-0000-4000-8000-000000000001',
    });
    await getBootedServices().overlay.saveSettings(userId, { width: 1280, height: 720 });
    await getBootedServices().overlay.saveTrigger(userId, { sourceType: 'command', commandId: rango! }, true, [
      { type: 'media', durationSeconds: 8, delaySeconds: 2, config: { volume: 50 }, assetId: asset.id },
    ]);
    await getBootedServices().overlay.saveTrigger(userId, { sourceType: 'powerup', eventKey: 'hidratate' }, false, textElement, 45, true);

    const exported = await transfer.exportUserData(userId);
    expect(exported.overlay).toEqual({
      width: 1280,
      height: 720,
      assets: [{ sha256: 'a'.repeat(64), originalName: 'alerta.png', mediaType: 'image/png', sizeBytes: 10 }],
      triggers: [
        { sourceType: 'command', command: '!rango', enabled: true, elements: [{ type: 'media', durationSeconds: 8, delaySeconds: 2, config: { volume: 50 }, asset: 'a'.repeat(64) }] },
        { sourceType: 'powerup', eventKey: 'hidratate', enabled: false, cooldownSeconds: 45, queued: true, elements: [{ type: 'text', durationSeconds: 5, config: { content: [[{ text: 'hola' }]], style: { ...DEFAULT_TEXT_STYLE } } }] },
      ],
    });

    const summary = await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(JSON.parse(JSON.stringify(exported))), true);
    expect(summary.overlay).toEqual({ added: 2, skipped: 0 });
    expect(await transfer.exportUserData(userId)).toEqual(exported);
    expect((await commandIds()).rango).toBe(rango);

    const again = await transfer.importUserData(userId, getBootedServices().channels.parseExportedData(JSON.parse(JSON.stringify(exported))), false);
    expect(again.overlay).toEqual({ added: 0, skipped: 2 });
  });

  it('refuses an overlay whose files are not in the library, changing nothing', async () => {
    const data = { ...sampleData(), overlay: {
      width: 1920, height: 1080, assets: [{ sha256: 'b'.repeat(64), originalName: 'x.png', mediaType: 'image/png', sizeBytes: 1 }],
      triggers: [{ sourceType: 'eventsub', eventKey: 'onfollow', enabled: true, elements: [{ type: 'media', durationSeconds: 5, config: {}, asset: 'b'.repeat(64) }] }],
    } };
    await expect(transfer.importUserData(userId, getBootedServices().channels.parseExportedData(data), false)).rejects.toThrow('not in the channel library');
    expect(await query('SELECT * FROM chat_command_value')).toEqual([]);
  });

  it('rolls everything back when a write fails', async () => {
    await execute(`CREATE TRIGGER fail_timer BEFORE INSERT ON chat_timer BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
    await expect(transfer.importUserData(userId, getBootedServices().channels.parseExportedData(sampleData()), false)).rejects.toThrow('forced failure');
    expect(await query('SELECT * FROM chat_command_value')).toEqual([]);
    expect(await query('SELECT * FROM chat_event')).toEqual([]);
  });

  it('exports an account without data', async () => {
    await expect(transfer.exportUserData(userId)).resolves.toEqual({
      commands: [],
      reactions: [],
      events: [],
      timers: [],
      lists: [],
    });
  });
});
