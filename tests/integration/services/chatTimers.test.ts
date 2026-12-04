import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, OWNER_ID, getBootedRepos } from '../../helpers/app';
import type { ChannelContext } from '../../../src/domain/channel';
import { createFakeChat, FakeChat } from '../../helpers/chat';
import logger from '../../../src/utils/logger';

vi.mock('../../../src/services/botEvents', () => ({ sendEventCommandExecuted: vi.fn(async () => undefined) }));
vi.mock('../../../src/services/twitch/auth', () => ({ getBotTokens: vi.fn(), getBroadcastTokens: vi.fn() }));

type ChatTimerScheduler = import('../../../src/services/chatTimers').ChatTimerScheduler;
type ChatTimersDb = import('../../../src/db/repositories').Repositories['chatTimers'];
let scheduler: ChatTimerScheduler;
let timersDb: ChatTimersDb;
let chat: FakeChat;
let channel: ChannelContext;

const MINUTE = 60 * 1000;

beforeEach(async () => {
  const { chatCommands } = await bootApp();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  timersDb = getBootedRepos().chatTimers;
  chat = createFakeChat();
  channel = createTestChannel({ stream: { isOnline: true } });
  const { ChatTimerScheduler } = await import('../../../src/services/chatTimers');
  scheduler = new ChatTimerScheduler(chat.client, channel);
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
  await chatCommands.addChatCommand(OWNER_ID, 'streamer', ['redes'], { response: 'Seguime en redes' }, '');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

const advanceMinutes = async (minutes: number) => {
  await vi.advanceTimersByTimeAsync(minutes * MINUTE);
  await vi.waitFor(async () => { await new Promise((resolve) => setImmediate(resolve)); });
};

describe('chat timers', () => {
  it('does nothing until it is started', async () => {
    await timersDb.addChatTimer(OWNER_ID, 'uno', 1, 'x');
    await scheduler.reload();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('runs every stored timer on its own interval with the timer context', async () => {
    await timersDb.addChatTimer(OWNER_ID, 'rapido', 1, '{TIMER_NAME}: {USER.username} online={STREAM_IS_ONLINE}');
    await timersDb.addChatTimer(OWNER_ID, 'lento', 3, '{command=(!redes)}');
    await scheduler.start();
    expect(vi.getTimerCount()).toBe(2);
    expect(logger.info).toHaveBeenCalledWith('Chat timers scheduled: lento (3 min), rapido (1 min)');

    await advanceMinutes(1);
    await vi.waitFor(() => expect(chat.messages()).toHaveLength(1));
    expect(chat.messages()[0]).toMatch(/^rapido: streamer online=true$/);

    await advanceMinutes(2);
    await vi.waitFor(() => expect(chat.messages()).toHaveLength(4));
    expect(chat.messages().filter((message) => message === 'Seguime en redes')).toHaveLength(1);
  });

  it('stays quiet while the stream is offline', async () => {
    await timersDb.addChatTimer(OWNER_ID, 'uno', 1, 'hola');
    await scheduler.start();
    channel.stream.isOnline = false;
    await advanceMinutes(5);
    expect(chat.say).not.toHaveBeenCalled();
    channel.stream.isOnline = true;
    await advanceMinutes(1);
    await vi.waitFor(() => expect(chat.messages()).toEqual(['hola']));
  });

  it('reloads the timers, replacing the old intervals', async () => {
    await timersDb.addChatTimer(OWNER_ID, 'uno', 1, 'viejo');
    await scheduler.start();
    await timersDb.addChatTimer(OWNER_ID, 'uno', 2, 'nuevo');
    await scheduler.reload();
    expect(vi.getTimerCount()).toBe(1);
    await advanceMinutes(1);
    expect(chat.say).not.toHaveBeenCalled();
    await advanceMinutes(1);
    await vi.waitFor(() => expect(chat.messages()).toEqual(['nuevo']));

    await timersDb.removeChatTimer(OWNER_ID, 'uno');
    await scheduler.reload();
    expect(vi.getTimerCount()).toBe(0);
    expect(logger.info).toHaveBeenLastCalledWith('Chat timers scheduled: none');
  });

  it('logs failing actions and keeps the timer running', async () => {
    await timersDb.addChatTimer(OWNER_ID, 'roto', 1, '{command=(!noexiste)}');
    await scheduler.start();
    await advanceMinutes(1);
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith(expect.stringMatching(/^Failed to execute chat timer "roto": /)));
    expect(vi.getTimerCount()).toBe(1);
  });

  it('logs when the timers cannot be loaded', async () => {
    const { execute } = await import('../../helpers/app');
    await execute('DROP TABLE chat_timer');
    await scheduler.start();
    expect(logger.error).toHaveBeenCalledWith('Failed to load chat timers:', expect.any(Error));
  });

  it('stops every interval and ignores later reloads', async () => {
    await timersDb.addChatTimer(OWNER_ID, 'uno', 1, 'hola');
    await scheduler.start();
    scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);
    await scheduler.reload();
    expect(vi.getTimerCount()).toBe(0);
    await advanceMinutes(1);
    expect(chat.say).not.toHaveBeenCalled();
  });

  it('is reloaded by the admin commands through the channel', async () => {
    channel.timers = scheduler;
    const dispatcher = await import('../../../src/commandDispatcher');
    const { CHAT_USERS } = await import('../../helpers/chat');
    await scheduler.start();
    const { command, value } = dispatcher.parseCommandMessage('!addtimer saludo / 1 / Hola chat');
    await dispatcher.executeCommand({ chat: chat.client, channel, user: CHAT_USERS.broadcaster, command, value });
    chat.clear();
    await advanceMinutes(1);
    await vi.waitFor(() => expect(chat.messages()).toEqual(['Hola chat']));
  });
});
