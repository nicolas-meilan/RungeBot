import type { ChatUser } from '@runge-bot/core/domain/chat';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, query, getBootedRepos, OWNER_USER_ID, getBootedServices } from '../helpers/app';
import { createFakeChat, FakeChat, CHAT_USERS } from '../helpers/chat';
import { useMockNetwork } from '../helpers/network';
import { UserRole } from '@runge-bot/core/actions/userRoles';

const overlay = vi.hoisted(() => ({ commandExecuted: vi.fn<(event: unknown) => Promise<void>>(async () => undefined) }));

const network = useMockNetwork();

type Dispatcher = typeof import('@runge-bot/core/commandDispatcher');
let dispatcher: Dispatcher;
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  await bootApp();
  dispatcher = await import('@runge-bot/core/commandDispatcher');
  chat = createFakeChat();
  channel = createTestChannel({ overlay });
});

const send = (message: string, user: ChatUser = CHAT_USERS.viewer) => {
  const { command, value } = dispatcher.parseCommandMessage(message);
  return dispatcher.executeCommand({ chat: chat.client, channel, user, command, value });
};

const addCommand = (
  aliases: string[],
  response: string,
  options: { roles?: UserRole[]; sub?: boolean } = {},
) => getBootedServices().commands.addCommand(OWNER_USER_ID, aliases, { response }, '', options.roles, options.sub);

const notifications = () => overlay.commandExecuted.mock.calls.map(([event]) => event as Record<string, unknown>);

describe('parseCommandMessage', () => {
  it('lowercases the command and keeps the rest of the message as the value', () => {
    expect(dispatcher.parseCommandMessage('!Hola   Mundo  Lindo ')).toEqual({ command: '!hola', value: 'Mundo  Lindo' });
    expect(dispatcher.parseCommandMessage('!solo')).toEqual({ command: '!solo', value: '' });
    expect(dispatcher.parseCommandMessage('')).toEqual({ command: '', value: '' });
  });
});

describe('stored commands', () => {
  it('ignores messages that are not commands', async () => {
    await expect(send('hola a todos')).resolves.toEqual([]);
    await expect(send('!unknown')).resolves.toEqual([]);
    expect(chat.say).not.toHaveBeenCalled();
    expect(overlay.commandExecuted).not.toHaveBeenCalled();
  });

  it('answers with the rendered response and notifies the overlay', async () => {
    await addCommand(['saludo'], 'Hola {USER.displayName} ({USER.isSub}), dijiste: {VALUE}');
    const commandId = channel.repos.chatCommands.getChatCommand(OWNER_USER_ID, 'saludo')!.id;
    await expect(send('!SALUDO que tal', CHAT_USERS.subscriber)).resolves.toEqual(['Hola Subby (true), dijiste: que tal']);
    expect(chat.say).toHaveBeenCalledWith('streamer', 'Hola Subby (true), dijiste: que tal');
    expect(notifications()).toEqual([{
      command: '!saludo',
      overlayTriggers: [{ sourceType: 'command', commandId }],
      source: 'chat',
      data: { input: 'que tal', username: 'subby' },
      user: CHAT_USERS.subscriber,
      commandValue: 'que tal',
      response: 'Hola Subby (true), dijiste: que tal',
    }]);
  });

  it('does nothing during its cooldown, whoever writes it, except mods and the broadcaster', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await getBootedServices().commands.addCommand(OWNER_USER_ID, ['clipcito'], { response: 'Clip!', cooldownSeconds: 30 }, '');
      await expect(send('!clipcito', CHAT_USERS.viewer)).resolves.toEqual(['Clip!']);
      vi.advanceTimersByTime(29_000);
      await expect(send('!clipcito', CHAT_USERS.subscriber)).resolves.toEqual([]);
      expect(notifications()).toHaveLength(1);
      await expect(send('!clipcito', CHAT_USERS.mod)).resolves.toEqual(['Clip!']);
      vi.advanceTimersByTime(30_000);
      await expect(send('!clipcito', CHAT_USERS.viewer)).resolves.toEqual(['Clip!']);
      expect(chat.messages()).toEqual(['Clip!', 'Clip!', 'Clip!']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stores a cooldown of whole seconds up to a day, and none for 0', async () => {
    const { commands } = getBootedServices();
    await expect(commands.addCommand(OWNER_USER_ID, ['lento'], { response: 'ok', cooldownSeconds: 0 }, '')).resolves.toMatchObject({ definition: { response: 'ok' } });
    expect(channel.repos.chatCommands.getChatCommand(OWNER_USER_ID, 'lento')!.definition).not.toHaveProperty('cooldownSeconds');
    await expect(commands.addCommand(OWNER_USER_ID, ['raro'], { response: 'ok', cooldownSeconds: 1.5 }, '')).rejects.toThrow('Command cooldown must be whole seconds');
    await expect(commands.addCommand(OWNER_USER_ID, ['largo'], { response: 'ok', cooldownSeconds: 86401 }, '')).rejects.toThrow('Command cooldown must be whole seconds');
  });

  it('uses the same stable overlay ID for every command alias', async () => {
    const command = await addCommand(['followage', 'followacho'], 'Antigüedad del follow');
    await send('!followage');
    await send('!followacho');
    expect(notifications().map(({ overlayTriggers }) => overlayTriggers)).toEqual([
      [{ sourceType: 'command', commandId: command.id }],
      [{ sourceType: 'command', commandId: command.id }],
    ]);
  });

  it('names a built-in command as its overlay trigger', async () => {
    await send('!help');
    expect(notifications()).toEqual([expect.objectContaining({ command: '!help', overlayTriggers: [{ sourceType: 'builtin', command: 'help' }] })]);
  });

  it('exposes the broadcaster, the stream state, and a timestamp', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(1_234_567);
    channel.stream.isOnline = true;
    await addCommand(['info'], '{BROADCASTER} {STREAM_IS_ONLINE} {TIMESTAMP} {USER.isBroadcaster}');
    await send('!info', CHAT_USERS.broadcaster);
    expect(chat.messages()).toEqual(['streamer true 1234567 true']);
    vi.useRealTimers();
  });

  it('returns compareDate duration units in the requested language', async () => {
    await addCommand(['ageen'], '{compareDate=(2026-01-01T00:00:00Z, 2026-01-02T01:00:00Z, en)}');
    await addCommand(['agees'], '{compareDate=(2026-01-01T00:00:00Z, 2026-01-02T01:00:00Z)}');
    await send('!ageen');
    await send('!agees');
    expect(chat.messages()).toEqual(['1 day and 1 hour', '1 día y 1 hora']);
  });

  it('reports the command arguments to the overlay', async () => {
    await addCommand(['dado'], '{user} sacó algo');
    await send('!dado ana');
    expect(notifications()[0]).toMatchObject({ command: '!dado', data: { user: 'ana' } });
  });

  it('denies commands to users without one of their roles, without notifying the overlay', async () => {
    await addCommand(['modonly'], 'secreto', { roles: [UserRole.MOD] });
    await expect(send('!modonly')).resolves.toEqual(['You are not allowed to do that']);
    expect(overlay.commandExecuted).not.toHaveBeenCalled();

    chat.clear();
    await expect(send('!modonly', CHAT_USERS.mod)).resolves.toEqual(['secreto']);
    await expect(send('!modonly', CHAT_USERS.vip)).resolves.toEqual(['You are not allowed to do that']);
    await expect(send('!modonly', CHAT_USERS.bot)).resolves.toEqual(['You are not allowed to do that']);
    await expect(send('!modonly', { ...CHAT_USERS.bot, isMod: true })).resolves.toEqual(['secreto']);
    await expect(send('!modonly', CHAT_USERS.broadcaster)).resolves.toEqual(['secreto']);
  });

  it('keeps a subscriber command from a VIP who is not subscribed', async () => {
    await addCommand(['subs'], 'para subs', { roles: [UserRole.SUBSCRIPTOR] });
    await expect(send('!subs', CHAT_USERS.vip)).resolves.toEqual(['You are not allowed to do that']);
    await expect(send('!subs', CHAT_USERS.mod)).resolves.toEqual(['You are not allowed to do that']);
    await expect(send('!subs', CHAT_USERS.subscriber)).resolves.toEqual(['para subs']);
    await expect(send('!subs', { ...CHAT_USERS.vip, isSubscriber: true })).resolves.toEqual(['para subs']);
  });

  it('does not run subcommands from the chat', async () => {
    await addCommand(['interno'], 'oculto', { sub: true });
    await expect(send('!interno', CHAT_USERS.broadcaster)).resolves.toEqual([]);
    expect(chat.say).not.toHaveBeenCalled();
  });

  it('passes JSON input as DATA', async () => {
    await addCommand(['onsub'], 'Gracias {DATA.user_name} por {DATA.months} meses');
    await expect(send('!onsub {"user_name":"Runge","months":3}')).resolves.toEqual(['Gracias Runge por 3 meses']);
    expect(notifications()[0].data).toEqual({ user_name: 'Runge', months: 3 });
  });

  it('explains invalid JSON input', async () => {
    await addCommand(['onsub'], '{DATA.user_name}');
    await expect(send('!onsub {nope')).resolves.toEqual([
      'The JSON argument is not valid. Use an object, for example {"user_name":"Runge"}.',
    ]);
  });

  it('answers a generic error when the command fails and logs the reason', async () => {
    const { default: logger } = await import('@runge-bot/core/utils/logger');
    await addCommand(['roto'], '{math=(1 / 0)}');
    await expect(send('!roto')).resolves.toEqual(['Could not run the command.']);
    expect(logger.error).toHaveBeenCalledWith('Failed to execute chat command "!roto": Math expression cannot divide by zero.');
  });

  it('does not answer when the response renders empty', async () => {
    await addCommand(['vacio'], '{silent=({VALUE})}');
    await expect(send('!vacio algo')).resolves.toEqual([]);
    expect(notifications()).toHaveLength(1);
  });

  it('uses default values for a lookup key and for missing arguments', async () => {
    const rank = await addCommand(['rango'], 'Rango de {player}: desconocido');
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'rango', '$result', 'runge', { $result: 'Inmortal 3' });
    await addCommand(['dos'], '{a} y {b}');
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'dos', '$arguments', 'VOID_ARGUMENTS', { a: 'uno', b: 'dos' });

    await expect(send('!rango RUNGE')).resolves.toEqual(['Inmortal 3']);
    await expect(send('!rango otro')).resolves.toEqual(['Rango de otro: desconocido']);
    await expect(send('!dos')).resolves.toEqual(['uno y dos']);
    await expect(send('!dos x / y')).resolves.toEqual(['x y y']);
    // VOID_ARGUMENTS fills the arguments only when none is sent; an empty section leaves its argument empty.
    await expect(send('!dos / y')).resolves.toEqual(['y y']);
    await expect(send('!dos x / b=y')).resolves.toEqual(['x y b=y']);
    expect(rank.id).toBeGreaterThan(0);
  });
});

describe('commands calling commands', () => {
  it('inserts the result of a subcommand', async () => {
    await addCommand(['texto'], 'interno de {VALUE}', { sub: true });
    await addCommand(['principal'], 'Resultado: {command=(!texto algo)}');
    await expect(send('!principal')).resolves.toEqual(['Resultado: interno de algo']);
  });

  it('passes rendered arguments to the called command', async () => {
    await addCommand(['eco'], '[{word}]', { sub: true });
    await addCommand(['grita'], '{command=(!eco {USER.username})}');
    await expect(send('!grita')).resolves.toEqual(['[viewer]']);
  });

  it('runs and calls aliases with underscores, and reads lists by name in any case', async () => {
    await addCommand(['sumar_punto'], 'punto para {word}', { sub: true });
    await addCommand(['dar_punto'], '{command=(!sumar_punto {word})}');
    await expect(send('!DAR_PUNTO ana')).resolves.toEqual(['punto para ana']);
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'Cola', { initialItem: { key: 'ana', value: 'Ana' } });
    await addCommand(['quien'], '{LIST.Cola.find(ana).value} {LIST.COLA.ison}');
    await expect(send('!quien')).resolves.toEqual(['Ana true']);
  });

  it('refuses to call commands with a higher permission', async () => {
    await addCommand(['secreto'], 'mod only', { roles: [UserRole.MOD], sub: true });
    await addCommand(['publico'], '{command=(!secreto)}');
    await expect(send('!publico', CHAT_USERS.mod)).resolves.toEqual(['You are not allowed to do that']);
  });

  it('stops cycles between commands', async () => {
    await addCommand(['a'], 'a{command=(!b)}');
    await addCommand(['b'], 'b{command=(!a)}');
    await expect(send('!a')).resolves.toEqual(['Could not run the command.']);
  });

  it('limits the chain to five levels', async () => {
    await addCommand(['c6'], 'fin', { sub: true });
    for (const level of [5, 4, 3, 2, 1]) {
      await addCommand([`c${level}`], `{command=(!c${level + 1})}`, { sub: level !== 1 });
    }
    await expect(send('!c1')).resolves.toEqual(['Could not run the command.']);
  });

  it('fails on unknown commands', async () => {
    await addCommand(['malo'], '{command=(!inexistente)}');
    await expect(send('!malo')).resolves.toEqual(['Could not run the command.']);
  });

  it('lets a viewer command write to a list through a built-in command (README !join example)', async () => {
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['join'], {
      response: '{if=({command=(!addlistitem players / {"key":"{USER.username}","value":"{USER.displayName}"})} == true / You joined! / You are already in or the list is closed.)}',
    });
    await addCommand(['players'], '{join=({LIST.players.value}, ", ")}');
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'players');
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'players', { denyDuplicateKeys: true });

    await expect(send('!join')).resolves.toEqual(['You joined!']);
    await expect(send('!join')).resolves.toEqual(['You are already in or the list is closed.']);
    await expect(send('!join', CHAT_USERS.vip)).resolves.toEqual(['You joined!']);
    await expect(send('!players')).resolves.toEqual(['Viewer, Vippy']);
  });

  it('refreshes {LIST} after a list command runs inside the same template', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q');
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['add'], {
      response: '{silent=({command=(!addlistitem q / {"key":"{VALUE}","value":"{VALUE}"})})}En cola: {join=({LIST.q.value}, ", ")}',
    });
    await expect(send('!add ana')).resolves.toEqual(['En cola: ana']);
    await expect(send('!add beto')).resolves.toEqual(['En cola: ana, beto']);
  });

  it('changes lists with list functions, answering true or false like the commands', async () => {
    await addCommand(['armar'], '{addlist=(cola)} {addlist=(cola)}');
    await expect(send('!armar')).resolves.toEqual(['true false']);
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'cola', { denyDuplicateKeys: true });
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['sumarme'], {
      response: '{if=({addlistitem=(cola, {"key":"{USER.username}","value":"{USER.displayName}"})} == true / Adentro {USER.displayName} / Ya estabas)}',
    });
    await addCommand(['cola'], 'Cola: {join=({LIST.cola.value}, ", ")}');
    await expect(send('!sumarme')).resolves.toEqual(['Adentro Viewer']);
    await expect(send('!sumarme')).resolves.toEqual(['Ya estabas']);
    await addCommand(['cambiar'], '{updatelistitem=(cola, viewer, "Viewer, el primero")} {updatelistitem=(cola, viewer, {"puntos":2})}');
    await expect(send('!cambiar')).resolves.toEqual(['true true']);
    await expect(send('!cola')).resolves.toEqual(['Cola: Viewer, el primero']);
    await addCommand(['abrir'], '{listoff=(cola)}{addlistitem=(cola, nadie)}{liston=(cola)}{addlistitem=(cola, "it\'s me")}');
    await expect(send('!abrir')).resolves.toEqual(['truefalsetruetrue']);
    await addCommand(['vaciar'], '{removelistitem=(cola, viewer)} {removelistitem=(cola, viewer)} {cleanlist=(cola)} {removelist=(cola)} {removelist=(cola)}');
    await expect(send('!vaciar')).resolves.toEqual(['true false true true false']);
  });

  it('passes a list function argument whole, slashes included, and refreshes {LIST} after it', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'juegos');
    await addCommand(['sugerir'], '{silent=({addlistitem=(juegos, {VALUE})})}Juegos: {join=({LIST.juegos.value}, " | ")}');
    await expect(send('!sugerir Half-Life 2 / Episode One')).resolves.toEqual(['Juegos: Half-Life 2 / Episode One']);
    await expect(send('!sugerir AC/DC Rocks')).resolves.toEqual(['Juegos: Half-Life 2 / Episode One | AC/DC Rocks']);
  });

  it('keeps the expiration action of addlist as written', async () => {
    await addCommand(['armar'], '{addlist=(sorteo, 12h, "{ITEM.value}, se terminó tu lugar")} {addlist=(otra, {"key":"a","value":"A"}, 1d, Chau {ITEM.value})}');
    await expect(send('!armar', CHAT_USERS.broadcaster)).resolves.toEqual(['true true']);
    expect(await query('SELECT name, expire_after_minutes, on_expire_action FROM chat_list ORDER BY name')).toEqual([
      { name: 'otra', expire_after_minutes: 24 * 60, on_expire_action: 'Chau {ITEM.value}' },
      { name: 'sorteo', expire_after_minutes: 12 * 60, on_expire_action: '{ITEM.value}, se terminó tu lugar' },
    ]);
  });

  it('answers false for list functions with wrong arguments', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q');
    await addCommand(['mal'], '{addlistitem=(q)} {addlistitem=(q, {"key":})} {updatelistitem=(q, a)} {removelistitem=(q, a, b)} {cleanlist=()} {addlist=(q, 10x)}');
    await expect(send('!mal')).resolves.toEqual(['false false false false false false']);
  });

  it('never lets templates change channel settings', async () => {
    await addCommand(['hack'], '{command=(!allowmodsadmincommands on)}');
    await expect(send('!hack', CHAT_USERS.broadcaster)).resolves.toEqual(['You are not allowed to do that']);
    const settings = getBootedRepos().channelSettings;
    expect(settings.getChannelSettings(OWNER_USER_ID).allowModAdminCommands).toBe(false);
  });

  it('sends a separate overlay event for withevent calls', async () => {
    await addCommand(['tts'], '{silent=({texto})}', { sub: true });
    await addCommand(['onbits'], 'Gracias!{withevent=(!tts {USER.username} mandó bits)}');
    await expect(send('!onbits')).resolves.toEqual(['Gracias!']);
    expect(notifications()).toEqual([
      { command: '!tts', overlayTriggers: [{ sourceType: 'command', commandId: expect.any(Number) }], source: 'command', data: { texto: 'viewer mandó bits' }, user: CHAT_USERS.viewer, commandValue: 'viewer mandó bits', response: '', silentResponse: 'viewer mandó bits' },
      { command: '!onbits', overlayTriggers: [{ sourceType: 'command', commandId: expect.any(Number) }], source: 'chat', data: { input: '', username: 'viewer' }, user: CHAT_USERS.viewer, commandValue: '', response: 'Gracias!' },
    ]);
  });
});

describe('silent and delayed responses', () => {
  afterEach(() => vi.useRealTimers());

  it('sends the silent text to the overlay only', async () => {
    await addCommand(['tts'], '{silent=({USER.displayName} dijo: {texto})}');
    await expect(send('!tts hola')).resolves.toEqual([]);
    expect(notifications()).toEqual([
      { command: '!tts', overlayTriggers: [{ sourceType: 'command', commandId: expect.any(Number) }], source: 'chat', data: { texto: 'hola' }, user: CHAT_USERS.viewer, commandValue: 'hola', response: '', silentResponse: 'Viewer dijo: hola' },
    ]);
  });

  it('answers now, sends the delayed message later, and announces it in the same event', async () => {
    vi.useFakeTimers();
    await addCommand(['listo'], '{delay=(20 / Link: https://x.tv/{VALUE})}', { sub: true });
    await addCommand(['clip'], 'Procesando{command=(!listo abc)}');
    await expect(send('!clip')).resolves.toEqual(['Procesando']);
    expect(notifications()).toEqual([expect.objectContaining({
      command: '!clip',
      response: 'Procesando',
      delayedResponses: [{ delaySeconds: 20, text: 'Link: https://x.tv/abc' }],
    })]);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(chat.messages()).toEqual(['Procesando']);
    await vi.advanceTimersByTimeAsync(1);
    expect(chat.messages()).toEqual(['Procesando', 'Link: https://x.tv/abc']);
    expect(notifications()).toHaveLength(1);
  });

  it('reports the delayed messages of a withevent call in its own event', async () => {
    vi.useFakeTimers();
    await addCommand(['aviso'], '{delay=(5 / después)}', { sub: true });
    await addCommand(['padre'], 'ya{withevent=(!aviso)}');
    await expect(send('!padre')).resolves.toEqual(['ya']);
    const [nested, parent] = notifications();
    expect(nested).toMatchObject({ command: '!aviso', delayedResponses: [{ delaySeconds: 5, text: 'después' }] });
    expect(parent).not.toHaveProperty('delayedResponses');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(chat.messages()).toEqual(['ya', 'después']);
  });

  it('rejects delays out of range or too many, without sending them', async () => {
    vi.useFakeTimers();
    await addCommand(['cero'], 'a{delay=(0 / b)}');
    await addCommand(['largo'], 'a{delay=(301 / b)}');
    await addCommand(['muchos'], '{delay=(1 / a)}{delay=(1 / b)}{delay=(1 / c)}{delay=(1 / d)}');
    await addCommand(['texto'], '{delay=(pronto / b)}');
    for (const command of ['!cero', '!largo', '!muchos', '!texto']) {
      await expect(send(command)).resolves.toEqual(['Could not run the command.']);
    }
    await vi.advanceTimersByTimeAsync(400_000);
    expect(chat.messages()).toEqual(Array(4).fill('Could not run the command.'));
  });
});

describe('built-in commands from the chat', () => {
  it('runs info commands for everyone', async () => {
    await expect(send('!help !help')).resolves.toEqual([
      '!help: show the description, usage, and permission of a specific command; usage: !help !command; permission: todos.',
    ]);
  });

  it('keeps admin commands for the broadcaster unless moderators are allowed', async () => {
    await expect(send('!addcommand !x / y', CHAT_USERS.mod)).resolves.toEqual(['You are not allowed to do that']);
    await send('!allowmodsadmincommands on', CHAT_USERS.broadcaster);
    chat.clear();
    await expect(send('!addcommand !x / y', CHAT_USERS.mod)).resolves.toEqual(['Command added: !x']);
    await expect(send('!allowmodsadmincommands off', CHAT_USERS.mod)).resolves.toEqual(['You are not allowed to do that']);
    await expect(send('!x')).resolves.toEqual(['y']);
  });
});

describe('endpoint commands', () => {
  it('reports the endpoint response to the overlay', async () => {
    network.use(http.get('https://api.example.com/rank/:player', ({ params }) => HttpResponse.json({ tier: `Oro de ${params.player}` })));
    await send('!addcommand !rank / url=(https://api.example.com/rank/{player} GET response="{ENDPOINT_RESPONSE.tier}")', CHAT_USERS.broadcaster);
    const commandId = channel.repos.chatCommands.getChatCommand(OWNER_USER_ID, 'rank')!.id;
    chat.clear();
    overlay.commandExecuted.mockClear();

    await expect(send('!rank runge')).resolves.toEqual(['Oro de runge']);
    expect(notifications()).toEqual([{
      command: '!rank',
      overlayTriggers: [{ sourceType: 'command', commandId }],
      source: 'chat',
      data: { player: 'runge' },
      user: CHAT_USERS.viewer,
      commandValue: 'runge',
      response: 'Oro de runge',
      endpointResponse: { tier: 'Oro de runge' },
    }]);
  });

  it('reports endpoint errors to the overlay', async () => {
    network.use(http.get('https://api.example.com/rank/:player', () => HttpResponse.json({ message: 'nope' }, { status: 500 })));
    await send('!addcommand !rank / url=(https://api.example.com/rank/{player} GET response="ok" error="Falló: {ENDPOINT_ERROR.status}")', CHAT_USERS.broadcaster);
    overlay.commandExecuted.mockClear();

    await expect(send('!rank x')).resolves.toEqual(['Falló: 500']);
    expect(notifications()[0]).toMatchObject({ endpointError: { status: 500, data: { message: 'nope' } } });
  });

  it('reports the error when a request cannot even start', async () => {
    await send('!addcommand !needs / url=(https://api.example.com/x GET headers={X-Key={MISSING_KEY}} response="ok")', CHAT_USERS.broadcaster);
    overlay.commandExecuted.mockClear();
    await expect(send('!needs')).resolves.toEqual(['Could not run the command.']);
    expect(notifications()[0].endpointError).toEqual({ message: expect.stringContaining('Variable {MISSING_KEY} is not set.') });
  });
});

describe('getCommandAllowedRoles', () => {
  it('returns the roles of built-in and stored commands', async () => {
    await addCommand(['vipcmd'], 'x', { roles: [UserRole.VIP] });
    expect(dispatcher.getCommandAllowedRoles('!help', channel)).toEqual([UserRole.BASIC]);
    expect(dispatcher.getCommandAllowedRoles('!addcommand', channel)).toEqual([]);
    expect(dispatcher.getCommandAllowedRoles('!vipcmd', channel)).toEqual([UserRole.VIP]);
    expect(dispatcher.getCommandAllowedRoles('!nothing', channel)).toBeUndefined();
  });
});

describe('executeChatEventAction', () => {
  const runAction = (action: string, runtimeContext: Record<string, unknown> = {}, sendResponse?: boolean) => (
    dispatcher.executeChatEventAction({ chat: chat.client, channel, action, runtimeContext, sendResponse })
  );

  it('does nothing for an empty action', async () => {
    await expect(runAction('   ')).resolves.toEqual({});
  });

  it('renders text actions with the event context', async () => {
    await expect(runAction('Gracias @@{USER.username} por {DATA.bits} bits', { USER: { username: 'ana' }, DATA: { bits: 100 } }))
      .resolves.toEqual({ response: 'Gracias @ana por 100 bits' });
    expect(chat.say).toHaveBeenCalledWith('streamer', 'Gracias @ana por 100 bits');
  });

  it('can keep the response out of the chat', async () => {
    await expect(runAction('hola', {}, false)).resolves.toEqual({ response: 'hola' });
    expect(chat.say).not.toHaveBeenCalled();
  });

  it('runs stored commands with broadcaster permission, forwarding the event data', async () => {
    await addCommand(['agradecer'], 'Gracias {USER.username}: {DATA.message}', { roles: [UserRole.MOD] });
    await expect(runAction('{command=(!agradecer {DATA})}', { USER: { username: 'ana' }, DATA: { message: 'hola' } }))
      .resolves.toEqual({ response: 'Gracias ana: hola' });
  });

  it('renders the arguments of a command call', async () => {
    await addCommand(['greet'], 'Hola {name}!');
    await expect(runAction('{command=(!greet {USER.username})}', { USER: { username: 'zoe' } })).resolves.toEqual({ response: 'Hola zoe!' });
  });

  it('runs built-in commands, returning their answer when the response is not sent', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q');
    await expect(runAction('{command=(!addlistitem q / {"key":"a","value":"A"})}', {}, false)).resolves.toEqual({ response: 'true' });
    expect(chat.say).not.toHaveBeenCalled();
    await runAction('{command=(!addlistitem q / {"key":"b","value":"B"})}');
    expect(chat.messages()).toEqual(['true']);
  });

  it('runs list functions in event actions', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'seguidores', { denyDuplicateKeys: true });
    await expect(runAction('{addlistitem=(seguidores, {USER.username})}', { USER: { username: 'ana' } }, false))
      .resolves.toEqual({ response: 'true' });
    await expect(runAction('{if=({addlistitem=(seguidores, {USER.username})} == true / nuevo / repetido)}', { USER: { username: 'ana' } }, false))
      .resolves.toEqual({ response: 'repetido' });
  });

  it('fails for unknown commands and for the channel settings command', async () => {
    await expect(runAction('{command=(!nope)}')).rejects.toThrow('Event action references unknown command "!nope".');
    await expect(runAction('{command=(!allowmodsadmincommands on)}')).rejects.toThrow('unknown command "!allowmodsadmincommands"');
  });

  it('runs stored endpoint actions and returns their telemetry', async () => {
    network.use(http.post('https://api.example.com/alert', async ({ request }) => HttpResponse.json({ received: await request.json() })));
    const { parseChatCommandRequestDirective } = await import('@runge-bot/core/services/chatCommandExecutor');
    const action = JSON.stringify(parseChatCommandRequestDirective(
      'url=(https://api.example.com/alert POST body={who={USER.username}} response="Alerta para {ENDPOINT_RESPONSE.received.who}")',
    ));
    await expect(runAction(action, { USER: { username: 'ana' } })).resolves.toEqual({
      response: 'Alerta para ana',
      endpointResponse: { received: { who: 'ana' } },
    });
  });
});

describe('sendEventActionResponse', () => {
  it('sanitizes, collapses repeated @, and skips empty responses', () => {
    dispatcher.sendEventActionResponse(chat.client, channel, '@@@ana\u0007 hola');
    dispatcher.sendEventActionResponse(chat.client, channel, ' \u0000 ');
    expect(chat.messages()).toEqual(['@ana hola']);
  });
});

describe('database side effects', () => {
  it('stores a command created from the chat and runs it', async () => {
    await send('!addcommand !hola,!hi / Hola {USER.displayName}! / MOD / Saluda', CHAT_USERS.broadcaster);
    expect(chat.messages()).toEqual(['Command added: !hola !hi']);
    expect(await query('SELECT alias FROM chat_command_alias ORDER BY alias')).toEqual([{ alias: 'hi' }, { alias: 'hola' }]);
    await expect(send('!hi', CHAT_USERS.mod)).resolves.toEqual(['Hola Moddy!']);
  });
});

describe('chat arguments', () => {
  const addGameCommand = async () => {
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['game'], {
      response: 'Categoría actualizada.',
      optionalArguments: ['title', 'tags'],
      request: {
        method: 'PATCH',
        url: 'https://api.example.com/channels',
        headers: {},
        body: { game_id: '{game}', title: '{title}', tags: '{split=({tags}, ",")}' },
        error: 'No se pudo actualizar.',
      },
    }, '');
    await getBootedServices().commands.setDefaultValues(OWNER_USER_ID, 'game', 'game_id', 'valorant', {
      game_id: '516575', title: 'Valorant en directo', tags: ['spanish', 'fps'],
    });
    const bodies: unknown[] = [];
    network.use(http.patch('https://api.example.com/channels', async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json({});
    }));
    return bodies;
  };

  it('fills the arguments in order, required ones first and then the optional ones', async () => {
    const bodies = await addGameCommand();
    await expect(send('!game valorant')).resolves.toEqual(['Categoría actualizada.']);
    await expect(send('!game valorant / Mi título')).resolves.toEqual(['Categoría actualizada.']);
    await expect(send('!game valorant / Mi título / chill, fps,')).resolves.toEqual(['Categoría actualizada.']);
    expect(bodies).toEqual([
      { game_id: '516575', title: 'Valorant en directo', tags: ['spanish', 'fps'] },
      { game_id: '516575', title: 'Mi título', tags: ['spanish', 'fps'] },
      { game_id: '516575', title: 'Mi título', tags: ['chill', 'fps'] },
    ]);
  });

  it('skips an argument with an empty section, and takes commas and name=value as text', async () => {
    const bodies = await addGameCommand();
    await send('!game valorant / / chill');
    await send('!game valorant / Hola, chat');
    await send('!game valorant / title=Hola');
    expect(bodies).toEqual([
      { game_id: '516575', title: 'Valorant en directo', tags: ['chill'] },
      { game_id: '516575', title: 'Hola, chat', tags: ['spanish', 'fps'] },
      { game_id: '516575', title: 'title=Hola', tags: ['spanish', 'fps'] },
    ]);
  });

  it('leaves out the list of an optional argument that was not sent and has no default', async () => {
    const bodies = await addGameCommand();
    await send('!game peak / Título');
    expect(bodies).toEqual([{ game_id: 'peak', title: 'Título' }]);
  });

  it('says what is wrong with the arguments', async () => {
    const bodies = await addGameCommand();
    await expect(send('!game valorant / a / b / c')).resolves.toEqual([
      'This command takes up to 3 argument(s), separated by /: game, title, tags.',
    ]);
    await expect(send('!game')).resolves.toEqual(['Missing command argument "game".']);
    expect(bodies).toEqual([]);
  });

  it('splits by the separator of the command, optional arguments included', async () => {
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['par'], {
      response: '{a}-{b}-{c}', argumentSeparator: '#', optionalArguments: ['c'],
    }, '');
    await expect(send('!par x#y#z')).resolves.toEqual(['x-y-z']);
    await expect(send('!par x#y')).resolves.toEqual(['x-y-']);
    await expect(send('!par x / y#z')).resolves.toEqual(['x / y-z-']);
  });

  it('keeps name=value in the commands that templates call', async () => {
    await addCommand(['dos'], '{a} y {b}', { sub: true });
    await addCommand(['llama'], '{command=(!dos uno / b=dos)}');
    await expect(send('!llama')).resolves.toEqual(['uno y dos']);
  });
});

describe('command prefix', () => {
  const usePrefix = (prefix: string) => getBootedServices().channelSettings.setSetting(OWNER_USER_ID, 'commandPrefix', prefix);

  it('runs only commands named with !, which is how the runtime passes them', async () => {
    await addCommand(['hola'], 'Hola!');
    await expect(dispatcher.executeCommand({ chat: chat.client, channel, user: CHAT_USERS.viewer, command: 'hola', value: '' }))
      .resolves.toEqual([]);
    await expect(send('!hola')).resolves.toEqual(['Hola!']);
  });

  it('names the commands with the channel prefix in what the built-ins say', async () => {
    await usePrefix('?');
    await addCommand(['hola'], 'Hola!');
    await expect(send('!commands')).resolves.toEqual([expect.stringContaining('?hola')]);
    expect(chat.messages().join(' ')).not.toMatch(/!(hola|help|commands)/);
    await expect(send('!help ?hola')).resolves.toEqual(['?hola: no description set; usage: no arguments; permission: todos.']);
    await expect(send('!help nope')).resolves.toEqual(['Unknown command ?nope. Use ?help ?command to check a command.']);
  });

  it('takes aliases typed with the channel prefix in the admin commands', async () => {
    await usePrefix('?');
    await send('!addcommand ?saludo,?hi / Hola {USER.displayName}', CHAT_USERS.broadcaster);
    expect(chat.messages()).toEqual(['Command added: ?saludo ?hi']);
    await expect(send('!hi')).resolves.toEqual(['Hola Viewer']);
  });

  it('keeps ! in template references', async () => {
    await usePrefix('?');
    await send('!addtimer', CHAT_USERS.broadcaster);
    await send('!help addtimer');
    expect(chat.messages()[0]).toMatch(/^Usage: \?addtimer name/);
    expect(chat.messages()[1]).toMatch(/^\?addtimer: .*\{command=\(!alias\)\}.*usage: \?addtimer name/);
  });
});
