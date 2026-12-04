import type { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '../../../src/utils/logger';

const tmi = vi.hoisted(() => ({ clients: [] as unknown[], failConnect: { value: false } }));

vi.mock('tmi.js', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Client extends Emitter {
    state = 'CLOSED';

    connect = vi.fn(async () => {
      if (tmi.failConnect.value) throw new Error('cannot connect');
      this.state = 'OPEN';
      return ['irc.chat.twitch.tv', 443];
    });

    disconnect = vi.fn(async () => {
      if (this.state === 'CLOSED') throw new Error('Socket is not opened or connection is already closing.');
      this.state = 'CLOSED';
    });

    say = vi.fn(async (channel: string) => [channel]);

    constructor(public options: unknown) {
      super();
      tmi.clients.push(this);
    }

    readyState() { return this.state; }
  }
  return { default: { Client }, Client };
});

const auth = vi.hoisted(() => ({ getBotTokens: vi.fn() }));
vi.mock('../../../src/services/twitch/auth', () => auth);
const system = vi.hoisted(() => ({ delay: vi.fn<(ms: number) => Promise<undefined>>(async () => undefined), openBrowser: vi.fn() }));
vi.mock('../../../src/utils/system', () => system);

type Service = typeof import('../../../src/services/twitch/TwitchChatService').default;
let TwitchChatService: Service;
const onNewMessage = vi.fn();

type Client = EventEmitter & {
  options: unknown;
  state: string;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  say: ReturnType<typeof vi.fn>;
};
const clients = () => tmi.clients as Client[];
const lastClient = () => clients().at(-1)!;

const dropConnection = (client = lastClient()) => {
  client.state = 'CLOSED';
  client.emit('disconnected', 'network');
};

beforeEach(async () => {
  vi.resetModules();
  tmi.clients.splice(0);
  tmi.failConnect.value = false;
  auth.getBotTokens.mockReset().mockResolvedValue({ access_token: 'bot-token', refresh_token: 'r' });
  system.delay.mockClear();
  onNewMessage.mockReset();
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.warn).mockClear();
  vi.mocked(logger.error).mockClear();
  ({ default: TwitchChatService } = await import('../../../src/services/twitch/TwitchChatService'));
});

const repos = {} as import('../../../src/db/repositories').Repositories;
const initialize = () => TwitchChatService.initialize('botty', 'streamer', onNewMessage, repos);

describe('TwitchChatService', () => {
  it('connects the bot to the broadcaster channel with its token', async () => {
    await initialize();
    expect(auth.getBotTokens).toHaveBeenCalledWith(repos, { avoidLogin: true });
    expect(clients()).toHaveLength(1);
    expect(clients()[0].options).toEqual({
      identity: { username: 'botty', password: 'oauth:bot-token' },
      channels: ['streamer'],
    });
    expect(clients()[0].connect).toHaveBeenCalledOnce();
    expect(logger.info).toHaveBeenCalledWith('Connecting to Twitch chat for channel: streamer...');
    expect(logger.info).toHaveBeenCalledWith('Successfully connected to Twitch chat.');
  });

  it('does not connect without bot tokens', async () => {
    auth.getBotTokens.mockResolvedValue(undefined);
    await initialize();
    expect(clients()).toHaveLength(0);
    await expect(TwitchChatService.chat.say('streamer', 'hola')).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith('Twitch chat is not connected; the message was not sent.');
  });

  it('forwards chat messages to the handler and logs handler errors', async () => {
    await initialize();
    clients()[0].emit('message', '#streamer', { username: 'ana', 'user-id': '7' }, 'hola', false);
    expect(onNewMessage).toHaveBeenCalledWith({
      channel: 'streamer',
      text: 'hola',
      self: false,
      user: {
        id: '7',
        username: 'ana',
        displayName: 'ana',
        isBroadcaster: false,
        isMod: false,
        isVip: false,
        isSubscriber: false,
      },
    });

    onNewMessage.mockImplementation(() => { throw new Error('boom'); });
    clients()[0].emit('message', '#streamer', {}, 'x', false);
    expect(logger.error).toHaveBeenCalledWith('Error in message handler:');
  });

  it('exposes a chat port that never throws', async () => {
    await initialize();
    clients()[0].say.mockRejectedValueOnce(new Error('rate limited'));
    await expect(TwitchChatService.chat.say('streamer', 'hola')).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('Error sending a Twitch chat message:', expect.any(Error));
    await expect(TwitchChatService.chat.say('streamer', 'otra')).resolves.toBeUndefined();
    expect(clients()[0].say).toHaveBeenLastCalledWith('streamer', 'otra');
  });

  it('reconnects after a disconnection, waiting ten seconds, even though the old socket cannot be closed', async () => {
    await initialize();
    const [first] = clients();
    dropConnection(first);
    expect(logger.warn).toHaveBeenCalledWith('Twitch chat disconnected: network');
    await vi.waitFor(() => expect(clients()).toHaveLength(2));
    expect(system.delay).toHaveBeenCalledWith(10000);
    expect(first.disconnect).toHaveBeenCalled();
    expect(first.listenerCount('message')).toBe(0);
    expect(clients()[1].connect).toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('keeps the same chat reference working after reconnecting', async () => {
    await initialize();
    const chat = TwitchChatService.chat;
    dropConnection();
    await vi.waitFor(() => expect(clients()).toHaveLength(2));
    await chat.say('streamer', 'hola');
    expect(clients()[0].say).not.toHaveBeenCalled();
    expect(clients()[1].say).toHaveBeenCalledWith('streamer', 'hola');
  });

  it('reconnects when a method fails on a closed connection', async () => {
    await initialize();
    const [first] = clients();
    first.state = 'CLOSED';
    first.say.mockRejectedValueOnce(new Error('closed'));
    await TwitchChatService.chat.say('streamer', 'hola');
    expect(clients()).toHaveLength(2);
    expect(logger.error).not.toHaveBeenCalledWith('Error sending a Twitch chat message:', expect.anything());
  });

  it('gives up after three reconnections without messages, and starts counting again after a message', async () => {
    await initialize();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      dropConnection();
      await vi.waitFor(() => expect(clients()).toHaveLength(attempt + 1));
    }
    dropConnection();
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Error connecting chat'));
    expect(clients()).toHaveLength(4);

    lastClient().emit('message', '#streamer', {}, 'hola', false);
    dropConnection();
    await vi.waitFor(() => expect(clients()).toHaveLength(5));
  });

  it('ignores a disconnection while it is already reconnecting', async () => {
    await initialize();
    let release: () => void = () => undefined;
    system.delay.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(undefined); }));
    dropConnection(clients()[0]);
    clients()[0].emit('disconnected', 'again');
    release();
    await vi.waitFor(() => expect(clients()).toHaveLength(2));
    await new Promise((resolve) => setImmediate(resolve));
    expect(clients()).toHaveLength(2);
    expect(system.delay).toHaveBeenCalledOnce();
  });

  it('retries a failing first connection up to three times', async () => {
    tmi.failConnect.value = true;
    await initialize();
    expect(clients()).toHaveLength(4);
    expect(system.delay).toHaveBeenCalledTimes(3);
    expect(logger.error).toHaveBeenCalledWith('Chat error');
    expect(logger.error).toHaveBeenLastCalledWith('Error connecting chat');
    expect(logger.info).not.toHaveBeenCalledWith('Successfully connected to Twitch chat.');
  });

  it('stops retrying as soon as a connection works', async () => {
    tmi.failConnect.value = true;
    system.delay.mockImplementationOnce(async () => {
      tmi.failConnect.value = false;
      return undefined;
    });
    await initialize();
    expect(clients()).toHaveLength(2);
    expect(logger.info).toHaveBeenCalledWith('Successfully connected to Twitch chat.');
    expect(logger.error).not.toHaveBeenCalledWith('Error connecting chat');
  });

  it('retries when the bot tokens cannot be loaded', async () => {
    auth.getBotTokens.mockRejectedValueOnce(new Error('db down'));
    await initialize();
    expect(logger.error).toHaveBeenCalledWith('Chat error');
    expect(clients()).toHaveLength(1);
  });
});
