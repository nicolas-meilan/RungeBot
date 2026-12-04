import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel } from '../../helpers/app';
import type { ChannelContext } from '../../../src/domain/channel';
import { createFakeChat, FakeChat, CHAT_USERS } from '../../helpers/chat';

vi.mock('../../../src/services/botEvents', () => ({ sendEventCommandExecuted: vi.fn(async () => undefined) }));
vi.mock('../../../src/services/twitch/auth', () => ({ getBotTokens: vi.fn(), getBroadcastTokens: vi.fn() }));

type Dispatcher = typeof import('../../../src/commandDispatcher');
let dispatcher: Dispatcher;
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  await bootApp();
  dispatcher = await import('../../../src/commandDispatcher');
  chat = createFakeChat();
  channel = createTestChannel();
});

const send = async (message: string, user = CHAT_USERS.viewer): Promise<string[]> => {
  const { command, value } = dispatcher.parseCommandMessage(message);
  await dispatcher.executeCommand({ chat: chat.client, channel, user, command, value });
  return chat.messages();
};

const admin = async (message: string) => {
  await send(message, CHAT_USERS.broadcaster);
  chat.clear();
};

describe('command lists', () => {
  beforeEach(async () => {
    await admin('!addcommand !zeta,!alfa / x');
    await admin('!addcommand !sub / x / SUBSCRIPTOR');
    await admin('!addcommand !vipx / x / VIP');
    await admin('!addcommand !modx / x / MOD');
    await admin('!addcommand !inner / x / subcommand');
  });

  it('!commands lists the public commands and the info commands, sorted', async () => {
    await expect(send('!commands')).resolves.toEqual([
      'Commands: 💻 !admincommands 💻 !alfa 💻 !commands 💻 !help 💻 !modcommands 💻 !subcommands 💻 !vipcommands 💻 !zeta',
    ]);
  });

  it('!vipcommands lists the commands up to VIP', async () => {
    const [answer] = await send('!vipcommands');
    expect(answer.startsWith('VIP commands: 💻 ')).toBe(true);
    expect(answer.split(' 💻 ').slice(1)).toEqual(['!alfa', '!sub', '!vipx', '!zeta']);
  });

  it('!modcommands adds the delegable admin commands only when mods are allowed to use them', async () => {
    const [withoutAdmin] = await send('!modcommands');
    expect(withoutAdmin.split(' 💻 ').slice(1)).toEqual(['!alfa', '!modx', '!sub', '!vipx', '!zeta']);

    await admin('!allowmodsadmincommands on');
    const answer = (await send('!modcommands')).join(' 💻 ');
    expect(answer).toContain('!addcommand');
    expect(answer).toContain('!listoff');
    expect(answer).not.toContain('!allowmodsadmincommands');
  });

  it('!subcommands lists the internal subcommands', async () => {
    await expect(send('!subcommands')).resolves.toEqual(['Subcommands: 💻 !inner']);
  });

  it('!admincommands lists every admin command, split into several messages when needed', async () => {
    const messages = await send('!admincommands');
    expect(messages[0].startsWith('Admin commands: 💻 !addcommand')).toBe(true);
    const listed = messages.join(' ').split(/\s*💻\s*/).slice(1).map((item) => item.trim());
    expect(listed).toHaveLength(18);
    expect(listed).toContain('!allowmodsadmincommands');
    expect(messages.every((message) => message.length <= 500)).toBe(true);
  });
});

describe('!help', () => {
  it('describes itself without arguments', async () => {
    await expect(send('!help')).resolves.toEqual([
      '!help: show the description, usage, and permission of a specific command; usage: !help !command; permission: todos.',
    ]);
  });

  it('describes built-in commands, with or without the ! and in any case', async () => {
    await expect(send('!help ADDTIMER')).resolves.toEqual([
      '!addtimer: create or replace a recurring action that runs every given number of minutes while the stream is online; the action can be template text or {command=(!alias)}; usage: !addtimer name / minutes / action [/ description]; permission: broadcaster.',
    ]);
  });

  it('shows the admin permission as moderators once they are allowed', async () => {
    await admin('!allowmodsadmincommands on');
    const [answer] = await send('!help !addlist');
    expect(answer.endsWith('permission: moderador o superior.')).toBe(true);
    const [settings] = await (chat.clear(), send('!help !allowmodsadmincommands'));
    expect(settings.endsWith('permission: broadcaster.')).toBe(true);
  });

  it('answers for unknown commands', async () => {
    await expect(send('!help !nope')).resolves.toEqual(['Unknown command !nope. Use !help !command to check a command.']);
  });

  it.each([
    ['!addcommand !hola / Hola', '!hola: no description set; usage: no arguments; permission: todos.'],
    ['!addcommand !eco / {VALUE} / VIP / repite', '!eco: repite; usage: !eco [text]; permission: vip o superior.'],
    ['!addcommand !json / {DATA.user_name} / MOD', '!json: no description set; usage: !json {"user_name":"..."}; permission: moderador o superior.'],
    ['!addcommand !raw / {DATA} / BOT', '!raw: no description set; usage: !raw {"field":"..."}; permission: bot o broadcaster.'],
    ['!addcommand !uno / {player}', '!uno: no description set; usage: !uno <player>; permission: todos.'],
    ['!addcommand !espacio / {a} {b} / separator=" "', '!espacio: no description set; usage: !espacio <a> <b>; permission: todos.'],
    ['!addcommand !barra / {a} {b} / separator=|', '!barra: no description set; usage: !barra <a>|<b>; permission: todos.'],
    ['!addcommand !extra / {a} {b} {c} / optional=c / SUBSCRIPTOR', '!extra: no description set; usage: !extra <a> / b=... [/ c=...]; permission: suscriptor o superior.'],
  ])('describes stored commands: %s', async (definition, help) => {
    await admin(definition);
    const alias = definition.split(' ')[1];
    await expect(send(`!help ${alias}`)).resolves.toEqual([help]);
  });

  it('describes endpoint commands by their request arguments', async () => {
    await admin('!addcommand !rank / url=(https://api.example.com/r POST body={player, region} optional=region response="ok") / Rango');
    await expect(send('!help !rank')).resolves.toEqual([
      '!rank: Rango; usage: !rank <player> [/ region=...]; permission: todos.',
    ]);
  });
});
