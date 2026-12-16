import { beforeEach, describe, expect, it } from 'vitest';
import { bootApp, createTestChannel, execute, query, OWNER_USER_ID } from '../../helpers/app';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import { createFakeChat, FakeChat, CHAT_USERS } from '../../helpers/chat';
import { UserRole } from '@runge-bot/core/actions/userRoles';


type Dispatcher = typeof import('@runge-bot/core/commandDispatcher');
type ChatCommands = import('@runge-bot/core/domain/ports').Repositories['chatCommands'];
let dispatcher: Dispatcher;
let commands: ChatCommands;
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  ({ chatCommands: commands } = await bootApp());
  dispatcher = await import('@runge-bot/core/commandDispatcher');
  chat = createFakeChat();
  channel = createTestChannel();
});

const admin = async (message: string): Promise<string[]> => {
  const { command, value } = dispatcher.parseCommandMessage(message);
  return dispatcher.executeCommand({ chat: chat.client, channel, user: CHAT_USERS.broadcaster, command, value });
};

const stored = (alias: string) => commands.getChatCommand(OWNER_USER_ID, alias);

describe('!addcommand', () => {
  it('adds a text command with several aliases', async () => {
    await expect(admin('!addcommand !Hola, !hi / Hola {USER.displayName}!')).resolves.toEqual(['Command added: !hola !hi']);
    expect(stored('hi')).toMatchObject({
      aliases: ['hola', 'hi'],
      definition: { response: 'Hola {USER.displayName}!' },
      allowedRoles: [UserRole.BASIC],
      isSubcommand: false,
      description: '',
    });
  });

  it('reads the permission, the subcommand flag, and the description from the trailing sections', async () => {
    await admin('!addcommand !vipcmd / Solo VIPs / vip / subcommand / Comando para / VIPs');
    expect(stored('vipcmd')).toMatchObject({
      allowedRoles: [UserRole.VIP],
      isSubcommand: true,
      description: 'Comando para / VIPs',
    });
    await admin('!addcommand !modcmd / x / permission=moderador / subcommand=false');
    expect(stored('modcmd')).toMatchObject({ allowedRoles: [UserRole.MOD], isSubcommand: false });
    await admin('!addcommand !varios / x / role=mod, sub');
    expect(stored('varios')?.allowedRoles).toEqual([UserRole.SUBSCRIPTOR, UserRole.MOD]);
    await admin('!addcommand !solo / x / broadcaster');
    expect(stored('solo')?.allowedRoles).toEqual([]);
  });

  it('accepts accented permission names', async () => {
    await admin('!addcommand !pub / x / PÚBLICO');
    expect(stored('pub')?.allowedRoles).toEqual([UserRole.BASIC]);
  });

  it('lets the response contain / when the description is marked with description:', async () => {
    await expect(admin('!addcommand !ratio / 1 / 2 / MOD / description: Muestra / la razón')).resolves.toEqual(['Command added: !ratio']);
    expect(stored('ratio')).toMatchObject({
      definition: { response: '1 / 2' },
      allowedRoles: [UserRole.MOD],
      description: 'Muestra / la razón',
    });
  });

  it('stores the argument separator and the optional arguments', async () => {
    await admin('!addcommand !par / {a} vs {b} {c} / separator=" " / optional=c');
    expect(stored('par')?.definition).toEqual({ response: '{a} vs {b} {c}', argumentSeparator: ' ', optionalArguments: ['c'] });
    chat.clear();
    const { command, value } = dispatcher.parseCommandMessage('!par uno dos');
    await dispatcher.executeCommand({ chat: chat.client, channel, user: CHAT_USERS.viewer, command, value });
    expect(chat.messages()).toEqual(['uno vs dos']);
  });

  it('adds endpoint commands', async () => {
    await expect(admin('!addcommand !clima / url=(https://api.example.com/w?c={city} GET response="{ENDPOINT_RESPONSE.t}") / MOD / Clima'))
      .resolves.toEqual(['Command added: !clima']);
    expect(stored('clima')).toMatchObject({
      allowedRoles: [UserRole.MOD],
      description: 'Clima',
      definition: {
        response: '{ENDPOINT_RESPONSE.t}',
        request: { method: 'GET', url: 'https://api.example.com/w?c={city}', headers: {}, error: 'The request failed.' },
      },
    });
  });

  it('adds endpoint commands that build a list from an argument with split', async () => {
    await admin('!addcommand !cat / url=(https://api.example.com/c PATCH body={game,tags={split=({tags}, ",")}} optional=tags response="ok")');
    expect(stored('cat')?.definition.request?.body).toEqual({ game: '{game}', tags: '{split=({tags}, ",")}' });
  });

  it.each([
    ['!addcommand !x', 'Usage: !addcommand !command,!alias / response or url=(https://api.example.com PATCH body={field=value} response="Done") [/ MOD or role=sub,vip] [/ subcommand] [/ description]'],
    ['!addcommand !x, / y', 'The aliases and the response are required.'],
    ['!addcommand !x / (unclosed', 'Command contains an unclosed quote or parenthesis.'],
    ['!addcommand !x / y / MOD / VIP', 'The permission is repeated.'],
    ['!addcommand !x / y / role=mod / vip', 'The permission is repeated.'],
    ['!addcommand !x / y / subcommand / subcommand', 'The subcommand option is repeated.'],
    ['!addcommand !x / {a} {b} / separator=- / separator=+', 'The separator option is repeated.'],
    ['!addcommand !x / {a} / optional=a / optional=a', 'The optional option is repeated.'],
    ['!addcommand !x / y / permission=admin', 'Invalid permission. Use BASIC, SUBSCRIPTOR, VIP, MOD, BOT, or BROADCASTER, or several separated by commas.'],
    ['!addcommand !x / {a} / separator=|', 'Command argument separators require at least two arguments.'],
    ['!addcommand !x / url=(https://api.example.com GET response="x") / separator=|', 'In a command with a request, separator and optional go inside url=(...).'],
    ['!addcommand !x / url=(http://api.example.com GET response="x")', 'Requests must start with an HTTPS URL followed by a method.'],
    ['!addcommand !x / url=(https://localhost GET response="x")', 'Endpoints only support public HTTPS URLs.'],
    ['!addcommand !help / y', 'help is reserved for a built-in command.'],
    ['!addcommand !bad-alias / y', 'The alias "!bad-alias" is not valid.'],
  ])('answers %j with an explanation', async (message, answer) => {
    await expect(admin(message)).resolves.toEqual([answer]);
  });

  it('rejects aliases that already exist', async () => {
    await admin('!addcommand !uno / 1');
    await expect(admin('!addcommand !dos,!uno / 2')).resolves.toEqual(['uno already belongs to a command.']);
  });

  it('answers a generic message on internal errors', async () => {
    await execute('DROP TABLE chat_command_alias');
    await expect(admin('!addcommand !x / y')).resolves.toEqual(['Could not save the command because of an internal error.']);
  });
});

describe('!removecommand and !addcommanddescription', () => {
  it('removes aliases and tells whether the response was removed too', async () => {
    await admin('!addcommand !a,!b / x');
    await expect(admin('!removecommand !a')).resolves.toEqual(['Alias removed: !a. Its response stays because it still has other aliases.']);
    await expect(admin('!removecommand b')).resolves.toEqual(['Alias removed: !b. Its response was removed too because it had no other aliases.']);
    await expect(admin('!removecommand !b')).resolves.toEqual(['Alias !b not found.']);
  });

  it('shows the help without exactly one alias, and protects built-in commands', async () => {
    await expect(admin('!removecommand')).resolves.toEqual([
      '!removecommand: remove a command alias; if it was the last alias, the command and its default values are removed too; usage: !removecommand !alias; permission: broadcaster.',
    ]);
    chat.clear();
    await expect(admin('!removecommand !a !b')).resolves.toHaveLength(1);
    await expect(admin('!removecommand !help')).resolves.toEqual(['help is a built-in command and cannot be removed.']);
  });

  it('answers a generic message on internal errors', async () => {
    await execute('DROP TABLE chat_command_alias');
    await expect(admin('!removecommand !x')).resolves.toEqual(['Could not remove the alias because of an internal error.']);
  });

  it('changes descriptions, keeping their case', async () => {
    await admin('!addcommand !a,!b / x');
    await expect(admin('!addcommanddescription !B / Muestra Algo / Útil')).resolves.toEqual(['Description updated for !a, !b.']);
    expect(stored('a')?.description).toBe('Muestra Algo / Útil');
    await expect(admin('!addcommanddescription !a')).resolves.toEqual(['The description cannot be empty.']);
    await expect(admin('!addcommanddescription !no-valid / x')).resolves.toEqual(['Give a valid command alias.']);
    await expect(admin('!addcommanddescription !zzz / x')).resolves.toEqual(['Command !zzz not found.']);
  });
});

describe('default values', () => {
  beforeEach(async () => {
    await admin('!addcommand !rango / Rango de {player}: sin datos');
    await admin('!addcommand !dos / {a} y {b}');
    await admin('!addcommand !rank / url=(https://api.example.com/r POST body={player, region, tag} optional=region,tag response="ok")');
    chat.clear();
  });

  it('adds a response for a lookup key', async () => {
    await expect(admin('!addcommanddefaultvalue !rango / Runge / "Inmortal, 3"')).resolves.toEqual(['Default value added for !rango (Runge).']);
    const command = stored('rango')!;
    await expect(commands.getChatCommandDefaultValues(command.id, 'runge')).resolves.toEqual({ body: {}, result: 'Inmortal, 3' });
  });

  it('adds VOID_ARGUMENTS values in argument order', async () => {
    await expect(admin('!addcommanddefaultvalue !dos / VOID_ARGUMENTS / uno / dos')).resolves.toEqual(['Default value added for !dos (VOID_ARGUMENTS).']);
    await expect(commands.getChatCommandDefaultValues(stored('dos')!.id, 'void_arguments')).resolves.toEqual({ body: {}, arguments: { a: 'uno', b: 'dos' } });
  });

  it('adds body values from a field onwards, with comma lists as arrays', async () => {
    await expect(admin('!addcommanddefaultvalue !rank.region / runge / las / a, b')).resolves.toEqual(['Default value added for !rank (runge).']);
    await expect(commands.getChatCommandDefaultValues(stored('rank')!.id, 'runge')).resolves.toEqual({ body: { region: 'las', tag: ['a', 'b'] } });
  });

  it.each([
    ['!addcommanddefaultvalue !rango / x', 'Usage: !addcommanddefaultvalue !command[.field] / key / value [/ value ...] | !command / VOID_ARGUMENTS / argument1 / argument2'],
    ['!addcommanddefaultvalue rango! / x / y', 'The command must be a valid alias, optionally followed by .field.'],
    ['!addcommanddefaultvalue !nope / x / y', 'Command !nope not found.'],
    ['!addcommanddefaultvalue !rango / x / a,b', 'Without .field, the command must have a single argument and a single response value.'],
    ['!addcommanddefaultvalue !rango / x / y / z', 'Without .field, the command must have a single argument and a single response value.'],
    ['!addcommanddefaultvalue !dos / x / y', 'Without .field, the command must have a single argument and a single response value.'],
    ['!addcommanddefaultvalue !rango / "" / y', 'Default values cannot be empty.'],
    ['!addcommanddefaultvalue !dos.a / VOID_ARGUMENTS / x', 'VOID_ARGUMENTS does not accept .field.'],
    ['!addcommanddefaultvalue !dos / VOID_ARGUMENTS / x', 'VOID_ARGUMENTS needs one value for each required argument, in the command order.'],
    ['!addcommanddefaultvalue !dos / VOID_ARGUMENTS / x / y,z', 'VOID_ARGUMENTS needs one value for each required argument, in the command order.'],
    ['!addcommanddefaultvalue !rango.player / x / y', 'Default values with .field need a command with a request and a body.'],
    ['!addcommanddefaultvalue !rank.missing / x / y', 'The field "missing" is not in the request body.'],
    ['!addcommanddefaultvalue !rank / x / (y', 'Command contains an unclosed quote or parenthesis.'],
  ])('answers %j with an explanation', async (message, answer) => {
    await expect(admin(message)).resolves.toEqual([answer]);
  });

  it('removes default values', async () => {
    await admin('!addcommanddefaultvalue !rango / a / 1');
    await admin('!addcommanddefaultvalue !rango / b / 2');
    chat.clear();
    await expect(admin('!removedefaultvalue !rango / A')).resolves.toEqual(['Removed 1 default value(s) from !rango.']);
    await expect(admin('!removedefaultvalue !rango')).resolves.toEqual(['Removed 1 default value(s) from !rango.']);
    await expect(admin('!removedefaultvalue !rango')).resolves.toEqual(['No default values found for !rango.']);
    await expect(admin('!removedefaultvalue !rango / a / b')).resolves.toEqual([
      'Usage: !removedefaultvalue !command[.field] [/ key]',
    ]);
    await expect(admin('!removedefaultvalue !rango. / a')).resolves.toEqual(['The command must be a valid alias, optionally followed by .field.']);
    await expect(admin('!removedefaultvalue !zzz')).resolves.toEqual(['Command zzz not found.']);
  });
});

describe('events', () => {
  it('adds Twitch events by subscription type or key, and Power Ups by reward title', async () => {
    await expect(admin('!addevent channel.subscribe / Gracias {USER.username}! / agradece subs')).resolves.toEqual(['Event added: onsub.']);
    await expect(admin('!addevent Hidratate YA / A tomar agua')).resolves.toEqual(['Event added: hidratate ya.']);
    expect(await query('SELECT source_type, event_key, action, description FROM chat_event ORDER BY event_key')).toEqual([
      { source_type: 'powerup', event_key: 'hidratate ya', action: 'A tomar agua', description: '' },
      { source_type: 'eventsub', event_key: 'onsub', action: 'Gracias {USER.username}!', description: 'agradece subs' },
    ]);
  });

  it('accepts command calls to existing commands and stores endpoint actions as definitions', async () => {
    await admin('!addcommand !gracias / Gracias!');
    await expect(admin('!addevent onraid / { command = ( !GRACIAS {DATA} ) }')).resolves.toEqual(['Event added: onraid.']);
    await expect(admin('!addevent onfollow / {command=(!addlistitem q / x)}')).resolves.toEqual(['Event added: onfollow.']);
    await expect(admin('!addevent onbits / url=(https://api.example.com/b POST body={n={DATA.bits}} response="ok")'))
      .resolves.toEqual(['Event added: onbits.']);
    const rows = await query<{ event_key: string; action: string }>('SELECT event_key, action FROM chat_event ORDER BY event_key');
    expect(rows.find(({ event_key: key }) => key === 'onraid')?.action).toBe('{command=(!gracias {DATA})}');
    expect(JSON.parse(rows.find(({ event_key: key }) => key === 'onbits')!.action)).toMatchObject({
      response: 'ok',
      request: { method: 'POST', url: 'https://api.example.com/b', body: { n: '{DATA.bits}' } },
    });
  });

  it.each([
    ['!addevent onsub', 'Usage: !addevent event / action [/ description]'],
    ['!addevent a / b / c / d', 'Usage: !addevent event / action [/ description]'],
    ['!addevent onsub / !gracias', 'Write command references as {command=(!alias arguments)}.'],
    ['!addevent onsub / {command=(!nope)}', 'Command !nope not found.'],
    ['!addevent onsub / {command=(!allowmodsadmincommands on)}', '!allowmodsadmincommands can only be used from the chat.'],
    ['!addevent onsub / {command=(gracias)}', 'Wrap the command call in {command=(...)}, for example {command=(!onsub {DATA})}.'],
    ['!addevent onsub / url=(https://api.example.com GET)', 'Requests require a response template.'],
    ['!addevent onsub / (x', 'Command contains an unclosed quote or parenthesis.'],
    [`!addevent ${'k'.repeat(121)} / x`, 'The event name must have between 1 and 120 characters.'],
  ])('answers %j with an explanation', async (message, answer) => {
    await expect(admin(message)).resolves.toEqual([answer]);
  });

  it('removes events', async () => {
    await admin('!addevent onsub / x');
    chat.clear();
    await expect(admin('!removeevent channel.subscribe')).resolves.toEqual(['Event removed: onsub.']);
    await expect(admin('!removeevent onsub')).resolves.toEqual(['Event onsub not found.']);
    await expect(admin('!removeevent')).resolves.toEqual(['Give the event to remove.']);
  });

  it('answers a generic message on internal errors', async () => {
    await execute('DROP TABLE chat_event');
    await expect(admin('!addevent onsub / x')).resolves.toEqual(['Could not save the event because of an internal error.']);
    await expect(admin('!removeevent onsub')).resolves.toEqual(['Could not remove the event because of an internal error.']);
  });
});

describe('timers', () => {
  it('adds, replaces, and removes timers', async () => {
    await expect(admin('!addtimer Follow / 15 / Seguime! / recordatorio')).resolves.toEqual(['Timer added: follow, every 15 min.']);
    await expect(admin('!addtimer follow / 30 / {command=(!help)}')).resolves.toEqual(['Timer added: follow, every 30 min.']);
    expect(await query('SELECT name, interval_minutes, action FROM chat_timer')).toEqual([
      { name: 'follow', interval_minutes: 30, action: '{command=(!help)}' },
    ]);
    await expect(admin('!removetimer FOLLOW')).resolves.toEqual(['Timer removed: follow.']);
    await expect(admin('!removetimer follow')).resolves.toEqual(['Timer follow not found.']);
    await expect(admin('!removetimer')).resolves.toEqual(['Give the timer to remove.']);
  });

  it.each([
    ['!addtimer t / 5', 'Usage: !addtimer name / minutes / action [/ description]'],
    ['!addtimer t / 0 / x', 'The timer minutes must be a whole number between 1 and 1440.'],
    ['!addtimer t! / 5 / x', 'The timer name must have between 1 and 60 letters, numbers, or underscores.'],
    ['!addtimer t / 5 / !help', 'Write command references as {command=(!alias arguments)}.'],
    ['!addtimer t / 5 / "x', 'Command contains an unclosed quote or parenthesis.'],
  ])('answers %j with an explanation', async (message, answer) => {
    await expect(admin(message)).resolves.toEqual([answer]);
  });

  it('answers a generic message on internal errors', async () => {
    await execute('DROP TABLE chat_timer');
    await expect(admin('!addtimer t / 5 / x')).resolves.toEqual(['Could not save the timer because of an internal error.']);
    await expect(admin('!removetimer t')).resolves.toEqual(['Could not remove the timer because of an internal error.']);
  });
});

describe('lists', () => {
  it('answers true or false so lists can be used inside if', async () => {
    await expect(admin('!addlist cola de juego')).resolves.toEqual(['true']);
    await expect(admin('!addlist cola de juego')).resolves.toEqual(['false']);
    await channel.services.lists.saveList(channel.id, 'cola_de_juego', { denyDuplicateKeys: true });
    await expect(admin('!addlistitem cola_de_juego / {"key":"ana","value":"Ana"}')).resolves.toEqual(['true']);
    await expect(admin('!addlistitem cola_de_juego / {"key":"ana","value":"Otra"}')).resolves.toEqual(['false']);
    await expect(admin('!updatelistitem cola_de_juego / ana / {"value":"Ana María"}')).resolves.toEqual(['true']);
    await expect(admin('!listoff cola_de_juego')).resolves.toEqual(['true']);
    await expect(admin('!addlistitem cola_de_juego / {"key":"beto","value":"Beto"}')).resolves.toEqual(['false']);
    await expect(admin('!liston cola_de_juego')).resolves.toEqual(['true']);
    await expect(admin('!addlistitem cola_de_juego / {"key":"beto","value":"Beto"}')).resolves.toEqual(['true']);
    await expect(admin('!removelistitem cola_de_juego / ana')).resolves.toEqual(['true']);
    await expect(admin('!removelistitem cola_de_juego / ana')).resolves.toEqual(['false']);
    await expect(admin('!cleanlist cola_de_juego')).resolves.toEqual(['true']);
    await expect(admin('!removelist cola_de_juego')).resolves.toEqual(['true']);
    await expect(admin('!removelist cola_de_juego')).resolves.toEqual(['false']);
  });

  it('takes a text as the item or its new value, and JSON only from { to }', async () => {
    const items = async () => (await query<{ data_json: string }>('SELECT data_json FROM chat_list_item ORDER BY id'))
      .map((row) => JSON.parse(row.data_json) as Record<string, unknown>);
    await admin('!addlist q');
    await channel.services.lists.saveList(channel.id, 'q', { denyDuplicateKeys: true });
    await expect(admin('!addlistitem q / ana')).resolves.toEqual(['true']);
    await expect(admin('!addlistitem q / ana')).resolves.toEqual(['false']);
    await expect(admin('!addlistitem q / AC/DC')).resolves.toEqual(['true']);
    await expect(admin('!addlistitem q / {"key":"web","value":"https://example.com/a"}')).resolves.toEqual(['true']);
    await expect(admin('!addlistitem q / {solo una llave')).resolves.toEqual(['true']);
    await expect(admin('!addlistitem q / {no es json}')).resolves.toEqual(['false']);
    await expect(admin('!updatelistitem q / ana / Ana María')).resolves.toEqual(['true']);
    await expect(admin('!updatelistitem q / web / {"puntos":3}')).resolves.toEqual(['true']);
    await expect(admin('!updatelistitem q / web / {mal}')).resolves.toEqual(['false']);
    expect(await items()).toEqual([
      expect.objectContaining({ key: 'ana', value: 'Ana María' }),
      expect.objectContaining({ key: 'AC/DC', value: 'AC/DC' }),
      expect.objectContaining({ key: 'web', value: 'https://example.com/a', puntos: 3 }),
      expect.objectContaining({ key: '{solo una llave', value: '{solo una llave' }),
    ]);
    await expect(admin('!removelistitem q / AC/DC')).resolves.toEqual(['true']);
  });

  it('creates a list with an item, an expiration, and an expiration action', async () => {
    await expect(admin('!addlist q / {"key":"a","value":"A"} / 14d / Chau {ITEM.value}')).resolves.toEqual(['true']);
    expect(await query('SELECT name, expire_after_minutes, on_expire_action FROM chat_list')).toEqual([
      { name: 'q', expire_after_minutes: 14 * 24 * 60, on_expire_action: 'Chau {ITEM.value}' },
    ]);
    await expect(admin('!addlist q / 30m')).resolves.toEqual(['true']);
    await expect(admin('!addlist q / 2h')).resolves.toEqual(['true']);
    expect(await query('SELECT expire_after_minutes, on_expire_action FROM chat_list')).toEqual([
      { expire_after_minutes: 120, on_expire_action: 'Chau {ITEM.value}' },
    ]);
    await expect(admin('!addlist q / off')).resolves.toEqual(['true']);
    expect(await query('SELECT expire_after_minutes FROM chat_list')).toEqual([{ expire_after_minutes: null }]);
  });

  it.each([
    '!addlist',
    '!addlist q / {bad json}',
    '!addlist q / 10x',
    '!addlist q / 367d',
    '!addlist q / off / action',
    '!addlist q / 1d / x / extra',
    '!addlist q / 1d / !help',
    '!addlistitem q',
    '!addlistitem q / not json',
    '!addlistitem missing / {"key":"a","value":"A"}',
    '!updatelistitem q / a',
    '!updatelistitem q / a / nope',
    '!removelistitem q',
    '!removelist',
    '!cleanlist',
    '!cleanlist missing',
    '!liston',
    '!listoff',
    '!liston missing',
  ])('answers false for %j', async (message) => {
    await expect(admin(message)).resolves.toEqual(['false']);
  });

  it('answers false on internal errors too', async () => {
    await execute('DROP TABLE chat_list_item');
    await execute('DROP TABLE chat_list');
    for (const message of [
      '!addlist q',
      '!removelist q',
      '!addlistitem q / {"key":"a","value":"A"}',
      '!updatelistitem q / a / {"value":"x"}',
      '!removelistitem q / a',
      '!cleanlist q',
      '!liston q',
      '!listoff q',
    ]) {
      chat.clear();
      await expect(admin(message)).resolves.toEqual(['false']);
    }
  });
});

describe('!allowmodsadmincommands', () => {
  it('shows the current state and changes it', async () => {
    await expect(admin('!allowmodsadmincommands')).resolves.toEqual([
      'Moderators cannot use the admin commands (off). Use !allowmodsadmincommands on|off to change it.',
    ]);
    await expect(admin('!allowmodsadmincommands ON')).resolves.toEqual(['Done: moderators can now use the admin commands.']);
    await expect(admin('!allowmodsadmincommands maybe')).resolves.toEqual([
      'Moderators can use the admin commands (on). Use !allowmodsadmincommands on|off to change it.',
    ]);
    await expect(admin('!allowmodsadmincommands off')).resolves.toEqual(['Done: the admin commands are for the broadcaster only again.']);
  });

  it('answers a generic message on internal errors', async () => {
    await execute('DROP TABLE chat_channel_settings');
    await expect(admin('!allowmodsadmincommands on')).resolves.toEqual(['Could not save the change because of an internal error.']);
  });
});
