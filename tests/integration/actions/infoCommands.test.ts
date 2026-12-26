import { beforeEach, describe, expect, it } from 'vitest';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import { bootApp, createTestChannel, getBootedServices, OWNER_USER_ID } from '../../helpers/app';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import { createFakeChat, FakeChat, CHAT_USERS } from '../../helpers/chat';


type Dispatcher = typeof import('@runge-bot/core/commandDispatcher');
let dispatcher: Dispatcher;
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  await bootApp();
  dispatcher = await import('@runge-bot/core/commandDispatcher');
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
      'Commands: 💻 !admincommands 💻 !alfa 💻 !commands 💻 !help 💻 !hiddencommands 💻 !modcommands 💻 !vipcommands 💻 !zeta',
    ]);
  });

  it('!commands has the one to join a giveaway while people can join', async () => {
    const { giveaways } = getBootedServices();
    await giveaways.open(OWNER_USER_ID, { prize: 'Key', command: 'boss', allowedRoles: [UserRole.BASIC], language: 'en', battle: null, crySeconds: 0, durationSeconds: 60 });
    expect((await send('!commands'))[0]).toContain('💻 !alfa 💻 !boss 💻 !commands');
    chat.clear();
    await giveaways.setOpen(OWNER_USER_ID, false);
    expect((await send('!commands'))[0]).not.toContain('!boss');
  });

  it('!vipcommands lists the commands a VIP can run: their own and everyone\'s', async () => {
    const [answer] = await send('!vipcommands');
    expect(answer.startsWith('VIP commands: 💻 ')).toBe(true);
    expect(answer.split(' 💻 ').slice(1)).toEqual(['!alfa', '!vipx', '!zeta']);
  });

  it('!modcommands adds the delegable admin commands only when mods are allowed to use them', async () => {
    const [withoutAdmin] = await send('!modcommands');
    expect(withoutAdmin.split(' 💻 ').slice(1)).toEqual(['!alfa', '!modx', '!zeta']);

    await admin('!allowmodsadmincommands on');
    const answer = (await send('!modcommands')).join(' 💻 ');
    expect(answer).toContain('!addcommand');
    expect(answer).toContain('!listoff');
    expect(answer).not.toContain('!allowmodsadmincommands');
  });

  it('!hiddencommands lists the hidden subcommands', async () => {
    await expect(send('!hiddencommands')).resolves.toEqual(['Hidden commands: 💻 !inner']);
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
    expect(answer.endsWith('permission: moderadores.')).toBe(true);
    const [settings] = await (chat.clear(), send('!help !allowmodsadmincommands'));
    expect(settings.endsWith('permission: broadcaster.')).toBe(true);
  });

  it('answers for unknown commands', async () => {
    await expect(send('!help !nope')).resolves.toEqual(['Unknown command !nope. Use !help !command to check a command.']);
  });

  it.each([
    ['!addcommand !hola / Hola', '!hola: no description set; usage: no arguments; permission: todos.'],
    ['!addcommand !eco / {VALUE} / VIP / repite', '!eco: repite; usage: !eco [text]; permission: vips.'],
    ['!addcommand !json / {DATA.user_name} / MOD', '!json: no description set; usage: !json {"user_name":"..."}; permission: moderadores.'],
    ['!addcommand !raw / {DATA} / BOT', '!raw: no description set; usage: !raw {"field":"..."}; permission: bot.'],
    ['!addcommand !uno / {player}', '!uno: no description set; usage: !uno <player>; permission: todos.'],
    ['!addcommand !espacio / {a} {b} / separator=" "', '!espacio: no description set; usage: !espacio <a> <b>; permission: todos.'],
    ['!addcommand !barra / {a} {b} / separator=|', '!barra: no description set; usage: !barra <a>|<b>; permission: todos.'],
    ['!addcommand !extra / {a} {b} {c} / optional=c / SUBSCRIPTOR', '!extra: no description set; usage: !extra <a> / <b> [/ <c>]; permission: suscriptores.'],
  ])('describes stored commands: %s', async (definition, help) => {
    await admin(definition);
    const alias = definition.split(' ')[1];
    await expect(send(`!help ${alias}`)).resolves.toEqual([help]);
  });

  it('describes endpoint commands by their request arguments', async () => {
    await admin('!addcommand !rank / url=(https://api.example.com/r POST body={player, region} optional=region response="ok") / Rango');
    await expect(send('!help !rank')).resolves.toEqual([
      '!rank: Rango; usage: !rank <player> [/ <region>]; permission: todos.',
    ]);
  });
});
