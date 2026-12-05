import type { ChatUser } from '../../src/domain/chat';
import type { ChannelContext } from '../../src/domain/channel';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, OWNER_ID, query, getBootedRepos } from '../helpers/app';
import { createFakeChat, FakeChat, CHAT_USERS } from '../helpers/chat';
import { useMockNetwork } from '../helpers/network';
import { UserRole } from '../../src/actions/userRoles';

const overlay = vi.hoisted(() => ({ commandExecuted: vi.fn<(event: unknown) => Promise<void>>(async () => undefined) }));
vi.mock('../../src/services/twitch/auth', () => ({
  getAccountTokens: vi.fn(async (_repos: unknown, account: { twitchId: string }) => (
    account.twitchId === '2002' ? { access_token: 'bot-token', refresh_token: 'r' } : { access_token: 'user-token', refresh_token: 'r' }
  )),
}));

const network = useMockNetwork();

type Dispatcher = typeof import('../../src/commandDispatcher');
type ChatCommands = import('../../src/db/repositories').Repositories['chatCommands'];
let dispatcher: Dispatcher;
let commands: ChatCommands;
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  ({ chatCommands: commands } = await bootApp());
  dispatcher = await import('../../src/commandDispatcher');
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
  options: { role?: UserRole; sub?: boolean } = {},
) => commands.addChatCommand(OWNER_ID, 'streamer', aliases, { response }, '', options.role, options.sub);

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
    await expect(send('!SALUDO que tal', CHAT_USERS.subscriber)).resolves.toEqual(['Hola Subby (true), dijiste: que tal']);
    expect(chat.say).toHaveBeenCalledWith('streamer', 'Hola Subby (true), dijiste: que tal');
    expect(notifications()).toEqual([{
      command: '!saludo',
      source: 'chat',
      data: { input: 'que tal', username: 'subby' },
      response: 'Hola Subby (true), dijiste: que tal',
    }]);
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

  it('reports the command arguments to the overlay', async () => {
    await addCommand(['dado'], '{user} sacó algo');
    await send('!dado ana');
    expect(notifications()[0]).toMatchObject({ command: '!dado', data: { user: 'ana' } });
  });

  it('denies commands above the user role, without notifying the overlay', async () => {
    await addCommand(['modonly'], 'secreto', { role: UserRole.MOD });
    await expect(send('!modonly')).resolves.toEqual(['You are not allowed to do that']);
    expect(overlay.commandExecuted).not.toHaveBeenCalled();

    chat.clear();
    await expect(send('!modonly', CHAT_USERS.mod)).resolves.toEqual(['secreto']);
    await expect(send('!modonly', CHAT_USERS.bot)).resolves.toEqual(['secreto']);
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
    const { default: logger } = await import('../../src/utils/logger');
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
    await commands.addChatCommandDefaultValue(OWNER_ID, 'rango', '$result', 'runge', { $result: 'Inmortal 3' });
    await addCommand(['dos'], '{a} y {b}');
    await commands.addChatCommandDefaultValue(OWNER_ID, 'dos', '$arguments', 'VOID_ARGUMENTS', { a: 'uno', b: 'dos' });

    await expect(send('!rango RUNGE')).resolves.toEqual(['Inmortal 3']);
    await expect(send('!rango otro')).resolves.toEqual(['Rango de otro: desconocido']);
    await expect(send('!dos')).resolves.toEqual(['uno y dos']);
    await expect(send('!dos x / b=y')).resolves.toEqual(['x y y']);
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

  it('refuses to call commands with a higher permission', async () => {
    await addCommand(['secreto'], 'mod only', { role: UserRole.MOD, sub: true });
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
    await commands.addChatCommand(OWNER_ID, 'streamer', ['join'], {
      response: '{if=({command=(!addlistitem players / {"key":"{USER.username}","value":"{USER.displayName}"})} == true / You joined! / You are already in or the list is closed.)}',
    });
    await addCommand(['players'], '{join=({LIST.players.value}, ", ")}');
    const lists = getBootedRepos().chatLists;
    await lists.saveChatList(OWNER_ID, 'players');

    await expect(send('!join')).resolves.toEqual(['You joined!']);
    await expect(send('!join')).resolves.toEqual(['You are already in or the list is closed.']);
    await expect(send('!join', CHAT_USERS.vip)).resolves.toEqual(['You joined!']);
    await expect(send('!players')).resolves.toEqual(['Viewer, Vippy']);
  });

  it('refreshes {LIST} after a list command runs inside the same template', async () => {
    const lists = getBootedRepos().chatLists;
    await lists.saveChatList(OWNER_ID, 'q');
    await commands.addChatCommand(OWNER_ID, 'streamer', ['add'], {
      response: '{silent=({command=(!addlistitem q / {"key":"{VALUE}","value":"{VALUE}"})})}En cola: {join=({LIST.q.value}, ", ")}',
    });
    await expect(send('!add ana')).resolves.toEqual(['En cola: ana']);
    await expect(send('!add beto')).resolves.toEqual(['En cola: ana, beto']);
  });

  it('never lets templates change channel settings', async () => {
    await addCommand(['hack'], '{command=(!allowmodsadmincommands on)}');
    await expect(send('!hack', CHAT_USERS.broadcaster)).resolves.toEqual(['You are not allowed to do that']);
    const settings = getBootedRepos().channelSettings;
    expect(settings.getChannelSettings(OWNER_ID).allowModAdminCommands).toBe(false);
  });

  it('sends a separate overlay event for withevent calls', async () => {
    await addCommand(['tts'], '{silent=({texto})}', { sub: true });
    await addCommand(['onbits'], 'Gracias!{withevent=(!tts {USER.username} mandó bits)}');
    await expect(send('!onbits')).resolves.toEqual(['Gracias!']);
    expect(notifications()).toEqual([
      { command: '!tts', source: 'command', data: { texto: 'viewer mandó bits' }, response: '', silentResponse: 'viewer mandó bits' },
      { command: '!onbits', source: 'chat', data: { input: '', username: 'viewer' }, response: 'Gracias!' },
    ]);
  });
});

describe('silent and delayed responses', () => {
  afterEach(() => vi.useRealTimers());

  it('sends the silent text to the overlay only', async () => {
    await addCommand(['tts'], '{silent=({USER.displayName} dijo: {texto})}');
    await expect(send('!tts hola')).resolves.toEqual([]);
    expect(notifications()).toEqual([
      { command: '!tts', source: 'chat', data: { texto: 'hola' }, response: '', silentResponse: 'Viewer dijo: hola' },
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
    chat.clear();
    overlay.commandExecuted.mockClear();

    await expect(send('!rank runge')).resolves.toEqual(['Oro de runge']);
    expect(notifications()).toEqual([{
      command: '!rank',
      source: 'chat',
      data: { player: 'runge' },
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

describe('getCommandRequiredRole', () => {
  it('returns the role of built-in and stored commands', async () => {
    await addCommand(['vipcmd'], 'x', { role: UserRole.VIP });
    expect(dispatcher.getCommandRequiredRole('!help', channel)).toBe(UserRole.BASIC);
    expect(dispatcher.getCommandRequiredRole('!addcommand', channel)).toBe(UserRole.BROADCASTER);
    expect(dispatcher.getCommandRequiredRole('!vipcmd', channel)).toBe(UserRole.VIP);
    expect(dispatcher.getCommandRequiredRole('!nothing', channel)).toBeUndefined();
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
    await addCommand(['agradecer'], 'Gracias {USER.username}: {DATA.message}', { role: UserRole.MOD });
    await expect(runAction('{command=(!agradecer {DATA})}', { USER: { username: 'ana' }, DATA: { message: 'hola' } }))
      .resolves.toEqual({ response: 'Gracias ana: hola' });
  });

  it('renders the arguments of a command call', async () => {
    await addCommand(['greet'], 'Hola {name}!');
    await expect(runAction('{command=(!greet {USER.username})}', { USER: { username: 'zoe' } })).resolves.toEqual({ response: 'Hola zoe!' });
  });

  it('runs built-in commands, returning their answer when the response is not sent', async () => {
    const lists = getBootedRepos().chatLists;
    await lists.saveChatList(OWNER_ID, 'q');
    await expect(runAction('{command=(!addlistitem q / {"key":"a","value":"A"})}', {}, false)).resolves.toEqual({ response: 'true' });
    expect(chat.say).not.toHaveBeenCalled();
    await runAction('{command=(!addlistitem q / {"key":"b","value":"B"})}');
    expect(chat.messages()).toEqual(['true']);
  });

  it('fails for unknown commands and for the channel settings command', async () => {
    await expect(runAction('{command=(!nope)}')).rejects.toThrow('Event action references unknown command "!nope".');
    await expect(runAction('{command=(!allowmodsadmincommands on)}')).rejects.toThrow('unknown command "!allowmodsadmincommands"');
  });

  it('runs stored endpoint actions and returns their telemetry', async () => {
    network.use(http.post('https://api.example.com/alert', async ({ request }) => HttpResponse.json({ received: await request.json() })));
    const { parseChatCommandRequestDirective } = await import('../../src/services/chatCommandExecutor');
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
