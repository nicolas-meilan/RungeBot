import { beforeEach, describe, expect, it } from 'vitest';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import type { ChatUser } from '@runge-bot/core/domain/chat';
import { previewTemplate } from '@runge-bot/core/useCases/templatePreview';
import { bootApp, createTestChannel, getBootedRepos, getBootedServices, OWNER_USER_ID } from '../helpers/app';
import { CHAT_USERS, createFakeChat, FakeChat } from '../helpers/chat';

let dispatcher: typeof import('@runge-bot/core/commandDispatcher');
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  await bootApp();
  dispatcher = await import('@runge-bot/core/commandDispatcher');
  chat = createFakeChat();
  channel = createTestChannel();
});

const send = (message: string, user: ChatUser = CHAT_USERS.viewer) => {
  const { command, value } = dispatcher.parseCommandMessage(message);
  return dispatcher.executeCommand({ chat: chat.client, channel, user, command, value });
};
const add = (alias: string, response: string) => getBootedServices().commands.addCommand(OWNER_USER_ID, [alias], { response }, '');
const counterOf = (alias: string) => getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, alias)!.counter;

describe('{COUNTER}', () => {
  it('adds one per use, however many times it is written, and another command reads it without adding', async () => {
    await add('muerte', 'Muertes: {COUNTER} ({COUNTER})');
    await add('cuantas', 'Van {COUNTER.muerte}');
    await expect(send('!muerte')).resolves.toEqual(['Muertes: 1 (1)']);
    await expect(send('!muerte')).resolves.toEqual(['Muertes: 2 (2)']);
    await expect(send('!cuantas')).resolves.toEqual(['Van 2']);
    expect([counterOf('muerte'), counterOf('cuantas')]).toEqual([2, 0]);
  });

  it('goes on from the number set by hand, which has a limit', async () => {
    await add('muerte', '{COUNTER}');
    await getBootedServices().commands.setCounter(OWNER_USER_ID, 'muerte', 41);
    await expect(send('!muerte')).resolves.toEqual(['42']);
    await expect(getBootedServices().commands.setCounter(OWNER_USER_ID, 'muerte', -1)).rejects.toThrow();
  });
});

describe('{MENTIONED_USER}', () => {
  it('is whoever is named, or else whoever used the command', async () => {
    await add('abrazo', 'Abrazo para {MENTIONED_USER}');
    await expect(send('!abrazo @Lunita')).resolves.toEqual(['Abrazo para Lunita']);
    await expect(send('!abrazo Bruno')).resolves.toEqual(['Abrazo para Bruno']);
    await expect(send('!abrazo', CHAT_USERS.subscriber)).resolves.toEqual(['Abrazo para Subby']);
  });
});

describe('{if} with a slash in a text', () => {
  it('splits by the spaced ones, so a link or 24/7 stays whole', async () => {
    await add('horario', '{if=({USER.isMod} == true / https://twitch.tv/x / abierto 24/7)}');
    await expect(send('!horario', CHAT_USERS.mod)).resolves.toEqual(['https://twitch.tv/x']);
    await expect(send('!horario')).resolves.toEqual(['abierto 24/7']);
  });
});

describe('the preview of a text', () => {
  const preview = (text: string, kind: 'command' | 'reaction' | 'event' = 'command', eventKey?: string) => (
    previewTemplate(getBootedRepos(), { id: OWNER_USER_ID, broadcaster: 'streamer' }, { kind, text, eventKey })
  );

  it('shows what the bot would say with made-up people, without counting', async () => {
    await add('muerte', '{COUNTER}');
    await expect(previewTemplate(getBootedRepos(), { id: OWNER_USER_ID, broadcaster: 'streamer' }, { kind: 'command', text: 'Van {COUNTER}', alias: 'muerte' }))
      .resolves.toEqual({ preview: 'Van 1', problem: null, fix: null });
    expect(counterOf('muerte')).toBe(0);
    await expect(preview('{USER.displayName} y {MENTIONED_USER}')).resolves.toMatchObject({ preview: 'Lunita y Bruno' });
    await expect(preview('Llegan {DATA.viewers}', 'event', 'onraid')).resolves.toMatchObject({ preview: 'Llegan 25' });
  });

  it.each([
    ['{random=(1-100)}', 'random', '{random=(1, 100)}'],
    ['Hola {USER.displayname}', 'unknownVariable', 'Hola {USER.displayName}'],
    ['Hola {usuario.nombre}', 'unknownVariable', null],
    ['{COUNTER.nadie}', 'noCommand', null],
    ['{shout=(hola)}', 'unknownFunction', null],
  ])('says what is wrong with %s', async (text, code, fix) => {
    await expect(preview(text)).resolves.toMatchObject({ preview: null, problem: { code }, fix });
  });

  it('says which variables a reaction or an event does not have', async () => {
    await expect(preview('{MENTIONED_USER}', 'reaction')).resolves.toMatchObject({ problem: { code: 'onlyInCommands' } });
    await expect(preview('{COUNTER}', 'event', 'onfollow')).resolves.toMatchObject({ problem: { code: 'noCounter' } });
    await expect(preview('{DATA.viewers}', 'event', 'onfollow')).resolves.toMatchObject({ problem: { code: 'noEventField' } });
  });
});
