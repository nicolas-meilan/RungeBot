import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChannelContext, CommandExecutedEvent } from '@runge-bot/core/domain/channel';
import type { ChatUser } from '@runge-bot/core/domain/chat';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import { bootApp, createTestChannel, getBootedServices, OWNER_USER_ID } from '../../helpers/app';
import { CHAT_USERS, createFakeChat, type FakeChat } from '../../helpers/chat';

const overlay = vi.hoisted(() => ({ commandExecuted: vi.fn<(event: CommandExecutedEvent) => Promise<void>>(async () => undefined) }));

let chat: FakeChat;
let channel: ChannelContext;
let reactions: import('@runge-bot/core/services/chatReactions').ChatReactions;

beforeEach(async () => {
  await bootApp();
  overlay.commandExecuted.mockClear();
  chat = createFakeChat();
  channel = createTestChannel({ overlay });
  const { ChatReactions } = await import('@runge-bot/core/services/chatReactions');
  reactions = new ChatReactions(chat.client, channel);
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
});

afterEach(() => { vi.useRealTimers(); });

const add = (phrases: string[], action: string, cooldownSeconds?: number) => (
  getBootedServices().reactions.addReaction(OWNER_USER_ID, { phrases, action, cooldownSeconds })
);
const addCommand = (alias: string, response: string, options: { roles?: UserRole[]; sub?: boolean } = {}) => (
  getBootedServices().commands.addCommand(OWNER_USER_ID, [alias], { response }, '', options.roles, options.sub)
);
/** What the bot answers to a message. */
const write = async (text: string, user: ChatUser = CHAT_USERS.viewer) => {
  chat.clear();
  await reactions.handle(user, text);
  return chat.messages();
};
const passSeconds = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

describe('ChatReactions', () => {
  it('answers with who wrote, their roles, and what comes after the phrase', async () => {
    await add(['hola'], '{USER.displayName} ({USER.username}, mod {USER.isMod}, vip {USER.isVip}) en {BROADCASTER}: {VALUE}');
    await expect(write('¡HOLA! Qué  tal', CHAT_USERS.vip)).resolves.toEqual(['Vippy (vippy, mod false, vip true) en streamer: Qué tal']);
  });

  it('stays silent without a phrase that matches', async () => {
    await add(['hola'], 'Hola');
    await expect(write('chat, hola')).resolves.toEqual([]);
  });

  it('waits before it reacts again, whoever writes, and each reaction has its own wait', async () => {
    await add(['hola', 'buenas'], 'Hola', 10);
    await add(['chau'], 'Chau');
    await expect(write('hola')).resolves.toEqual(['Hola']);
    await expect(write('buenas', CHAT_USERS.broadcaster)).resolves.toEqual([]);
    await expect(write('chau', CHAT_USERS.mod)).resolves.toEqual(['Chau']);
    await passSeconds(9);
    await expect(write('hola')).resolves.toEqual([]);
    await passSeconds(1);
    await expect(write('hola')).resolves.toEqual(['Hola']);
    await expect(write('chau')).resolves.toEqual([]);
  });

  it('answers once when several people write at the same time', async () => {
    await add(['hola'], 'Hola');
    await Promise.all([reactions.handle(CHAT_USERS.viewer, 'hola'), reactions.handle(CHAT_USERS.mod, 'hola'), reactions.handle(CHAT_USERS.vip, 'hola')]);
    expect(chat.messages()).toEqual(['Hola']);
  });

  it('uses the reactions as they are now, without the wait of before the change', async () => {
    const { id } = await add(['hola'], 'Hola', 5);
    await expect(write('hola')).resolves.toEqual(['Hola']);
    await getBootedServices().reactions.updateReaction(OWNER_USER_ID, id, { phrases: ['hey'], action: 'Hey' });
    await expect(write('hola')).resolves.toEqual([]);
    await expect(write('hey')).resolves.toEqual(['Hey']);
    await getBootedServices().reactions.removeReaction(OWNER_USER_ID, id);
    await passSeconds(60);
    await expect(write('hey')).resolves.toEqual([]);
  });

  it('runs commands and subcommands, with what comes after the phrase when it is passed on', async () => {
    await addCommand('redes', '📸 @streamer');
    await addCommand('eco', 'Dijiste: {texto}', { sub: true });
    await add(['redes'], '{command=(!redes)}');
    await add(['repite'], '{command=(!eco {VALUE})}');
    await expect(write('redes?')).resolves.toEqual(['📸 @streamer']);
    await expect(write('repite Hola a Todos')).resolves.toEqual(['Dijiste: Hola a Todos']);
  });

  it('says nothing to someone who cannot use its command, and does not make the rest wait', async () => {
    await addCommand('secreto', 'Solo mods', { roles: [UserRole.MOD] });
    await add(['secreto'], '{command=(!secreto)}');
    await expect(write('secreto')).resolves.toEqual([]);
    await expect(write('secreto', CHAT_USERS.vip)).resolves.toEqual([]);
    await expect(write('secreto', CHAT_USERS.mod)).resolves.toEqual(['Solo mods']);
  });

  it('changes lists, like a command does', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'cola', {});
    await add(['me anoto'], '{if=({addlistitem=(cola, {USER.username})} == true / Listo, {USER.displayName} / Ya estabas)}', 5);
    await expect(write('Me anoto!')).resolves.toEqual(['Listo, Viewer']);
    await passSeconds(5);
    await expect(write('me anoto')).resolves.toEqual(['Ya estabas']);
  });

  it('sends the delayed messages', async () => {
    await add(['cuenta'], 'Tres{delay=(2 / Dos)}');
    await expect(write('cuenta')).resolves.toEqual(['Tres']);
    await passSeconds(2);
    expect(chat.messages()).toEqual(['Tres', 'Dos']);
  });

  it('tells the overlay nothing by itself, nor with {command}, only what it calls with {withevent}', async () => {
    const { id } = await addCommand('gg', '¡GG, {USER.displayName}!', { sub: true });
    await add(['hola'], 'Hola');
    await add(['uno'], '{command=(!gg)}');
    await add(['dos'], '{withevent=(!gg)}', 60);
    await write('hola');
    await expect(write('uno')).resolves.toEqual(['¡GG, Viewer!']);
    expect(overlay.commandExecuted).not.toHaveBeenCalled();

    await expect(write('dos')).resolves.toEqual(['¡GG, Viewer!']);
    expect(overlay.commandExecuted).toHaveBeenCalledOnce();
    expect(overlay.commandExecuted.mock.calls[0]![0]).toMatchObject({ overlayTriggers: [{ sourceType: 'command', commandId: id }] });
    // The wait protects the screen too.
    await write('dos');
    expect(overlay.commandExecuted).toHaveBeenCalledOnce();
  });

  it('logs an error without saying anything in the chat, and goes on working', async () => {
    await addCommand('temporal', 'x');
    await add(['roto'], '{command=(!temporal)}');
    await add(['hola'], 'Hola');
    await getBootedServices().commands.removeCommand(OWNER_USER_ID, 'temporal');
    const { default: logger } = await import('@runge-bot/core/utils/logger');
    await expect(write('roto')).resolves.toEqual([]);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('Failed to run a reaction: '));
    await expect(write('hola')).resolves.toEqual(['Hola']);
  });
});
