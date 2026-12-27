import type { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@runge-bot/core/utils/logger';

const tmi = vi.hoisted(() => ({ clients: [] as unknown[], failConnect: { value: false }, hangConnect: { value: false } }));

vi.mock('tmi.js', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Client extends Emitter {
    state = 'CLOSED';

    connect = vi.fn(async () => {
      if (tmi.hangConnect.value) await new Promise(() => undefined);
      if (tmi.failConnect.value) throw new Error('cannot connect');
      this.state = 'OPEN';
      return ['irc.chat.twitch.tv', 443];
    });

    disconnect = vi.fn(async () => {
      if (this.state === 'CLOSED') throw new Error('Socket is not opened or connection is already closing.');
      this.state = 'CLOSED';
    });

    say = vi.fn(async (channel: string) => [channel]);

    join = vi.fn(async (channel: string) => [channel]);

    part = vi.fn(async (channel: string) => [channel]);

    constructor(public options: unknown) {
      super();
      tmi.clients.push(this);
    }

    readyState() { return this.state; }
  }
  return { default: { Client }, Client };
});

const accessTokens = { get: vi.fn() };
const system = vi.hoisted(() => ({ delay: vi.fn<(ms: number) => Promise<undefined>>(async () => undefined) }));
vi.mock('@runge-bot/core/utils/system', () => system);

type ChatConnectionClass = typeof import('@runge-bot/twitch/chatConnection').ChatConnection;
let ChatConnection: ChatConnectionClass;
let connection: InstanceType<ChatConnectionClass>;
const onNewMessage = vi.fn();

type Client = EventEmitter & {
  options: unknown;
  state: string;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  say: ReturnType<typeof vi.fn>;
  join: ReturnType<typeof vi.fn>;
  part: ReturnType<typeof vi.fn>;
};
const clients = () => tmi.clients as Client[];
const lastClient = () => clients().at(-1)!;

const dropConnection = (client = lastClient()) => {
  client.state = 'CLOSED';
  client.emit('disconnected', 'network');
};

beforeEach(async () => {
  vi.resetModules();
  // The longest wait of each step; reconnectionDelays.test.ts checks how they spread.
  vi.spyOn(Math, 'random').mockReturnValue(1);
  tmi.clients.splice(0);
  tmi.failConnect.value = false;
  tmi.hangConnect.value = false;
  accessTokens.get.mockReset().mockResolvedValue('bot-token');
  system.delay.mockClear();
  onNewMessage.mockReset();
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.warn).mockClear();
  vi.mocked(logger.error).mockClear();
  ({ ChatConnection } = await import('@runge-bot/twitch/chatConnection'));
  connection = new ChatConnection({ twitchId: '2002', twitchUsername: 'botty' }, accessTokens);
});

afterEach(() => {
  vi.mocked(Math.random).mockRestore();
});

const initialize = () => {
  connection.join('streamer', onNewMessage);
  return connection.connect();
};

describe('ChatConnection', () => {
  it('connects the bot to the broadcaster channel with its token', async () => {
    await initialize();
    expect(accessTokens.get).toHaveBeenCalledWith({ twitchId: '2002', twitchUsername: 'botty' });
    expect(clients()).toHaveLength(1);
    expect(clients()[0].options).toEqual({
      identity: { username: 'botty', password: 'oauth:bot-token' },
      channels: ['streamer'],
      connection: { reconnect: false },
    });
    expect(clients()[0].connect).toHaveBeenCalledOnce();
    expect(logger.info).toHaveBeenCalledWith('Connecting to Twitch chat for channel: streamer...');
    expect(logger.info).toHaveBeenCalledWith('Successfully connected to Twitch chat.');
  });

  it('does not connect without bot tokens', async () => {
    accessTokens.get.mockResolvedValue(undefined);
    await initialize();
    expect(clients()).toHaveLength(0);
    await expect(connection.chat.say('streamer', 'hola')).resolves.toBeUndefined();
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

    const error = new Error('boom');
    onNewMessage.mockImplementation(() => { throw error; });
    clients()[0].emit('message', '#streamer', {}, 'x', false);
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Error in message handler:', error));

    onNewMessage.mockRejectedValue(error);
    clients()[0].emit('message', '#streamer', {}, 'y', false);
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledTimes(2));
  });

  it('exposes a chat port that never throws', async () => {
    await initialize();
    clients()[0].say.mockRejectedValueOnce(new Error('rate limited'));
    await expect(connection.chat.say('streamer', 'hola')).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('Error sending a Twitch chat message:', expect.any(Error));
    await expect(connection.chat.say('streamer', 'otra')).resolves.toBeUndefined();
    expect(clients()[0].say).toHaveBeenLastCalledWith('streamer', 'otra');
  });

  it('reconnects after a disconnection, even though the old socket cannot be closed', async () => {
    await initialize();
    const [first] = clients();
    dropConnection(first);
    expect(logger.warn).toHaveBeenCalledWith('Twitch chat disconnected: network');
    await vi.waitFor(() => expect(clients()).toHaveLength(2));
    expect(system.delay).toHaveBeenCalledWith(1_000);
    expect(first.disconnect).toHaveBeenCalled();
    expect(first.listenerCount('message')).toBe(0);
    expect(clients()[1].connect).toHaveBeenCalled();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('keeps the same chat reference working after reconnecting', async () => {
    await initialize();
    const chat = connection.chat;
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
    await connection.chat.say('streamer', 'hola');
    await vi.waitFor(() => expect(clients()).toHaveLength(2));
    expect(logger.error).not.toHaveBeenCalledWith('Error sending a Twitch chat message:', expect.anything());
  });

  it('never stops trying, waiting longer each time, and starts over after a connection that lasted', async () => {
    await initialize();
    const now = vi.spyOn(Date, 'now');
    tmi.failConnect.value = true;
    system.delay.mockImplementation(async () => {
      if (system.delay.mock.calls.length === 9) tmi.failConnect.value = false;
      return undefined;
    });
    dropConnection();
    await vi.waitFor(() => expect(clients()).toHaveLength(10));
    expect(system.delay.mock.calls.flat()).toEqual([1_000, 2_000, 5_000, 10_000, 20_000, 30_000, 60_000, 60_000, 60_000]);
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledTimes(12));

    now.mockReturnValue(Date.now() + 60_000);
    dropConnection();
    await vi.waitFor(() => expect(clients()).toHaveLength(11));
    expect(system.delay).toHaveBeenLastCalledWith(1_000);
    now.mockRestore();
    system.delay.mockReset().mockResolvedValue(undefined);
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

  it('does not make the start wait for a chat that cannot connect: it keeps trying in the background', async () => {
    tmi.failConnect.value = true;
    let release: () => void = () => undefined;
    system.delay.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(undefined); }));
    await initialize();
    expect(clients()).toHaveLength(1);
    expect(logger.error).toHaveBeenCalledWith('Chat error');
    tmi.failConnect.value = false;
    release();
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Successfully connected to Twitch chat.'));
    expect(clients()).toHaveLength(2);
  });

  it('gives up a connection that Twitch never answers and tries another one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      tmi.hangConnect.value = true;
      const starting = initialize();
      await vi.advanceTimersByTimeAsync(29_999);
      expect(clients()).toHaveLength(1);
      tmi.hangConnect.value = false;
      await vi.advanceTimersByTimeAsync(1);
      await starting;
      await vi.advanceTimersByTimeAsync(0);
      expect(clients()).toHaveLength(2);
      expect(logger.info).toHaveBeenCalledWith('Successfully connected to Twitch chat.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('replaces a connection that got stuck closing and never says that it disconnected', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    try {
      await initialize();
      const [hung] = clients();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(clients()).toHaveLength(1);

      hung.state = 'CLOSING';
      hung.disconnect.mockImplementation(() => new Promise(() => undefined));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(logger.warn).toHaveBeenCalledWith('Twitch chat stopped answering.');
      await vi.advanceTimersByTimeAsync(2_000);
      expect(clients()).toHaveLength(2);
      expect(hung.listenerCount('message')).toBe(0);

      await vi.advanceTimersByTimeAsync(60_000);
      expect(clients()).toHaveLength(2);
      await connection.stop();
      lastClient().state = 'CLOSING';
      await vi.advanceTimersByTimeAsync(60_000);
      expect(clients()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops retrying as soon as a connection works', async () => {
    tmi.failConnect.value = true;
    system.delay.mockImplementationOnce(async () => {
      tmi.failConnect.value = false;
      return undefined;
    });
    await initialize();
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Successfully connected to Twitch chat.'));
    expect(clients()).toHaveLength(2);
  });

  it('retries when the bot tokens cannot be loaded', async () => {
    accessTokens.get.mockRejectedValueOnce(new Error('db down'));
    await initialize();
    expect(logger.error).toHaveBeenCalledWith('Chat error');
    await vi.waitFor(() => expect(clients()).toHaveLength(1));
  });

  it('joins every registered channel with one client and routes each message to its channel', async () => {
    const other = vi.fn();
    connection.join('Otro', other);
    await initialize();
    expect(clients()).toHaveLength(1);
    expect((clients()[0].options as { channels: string[] }).channels).toEqual(['otro', 'streamer']);

    clients()[0].emit('message', '#streamer', {}, 'hola', false);
    clients()[0].emit('message', '#otro', {}, 'chau', false);
    clients()[0].emit('message', '#nadie', {}, 'x', false);
    expect(onNewMessage).toHaveBeenCalledOnce();
    expect(onNewMessage.mock.calls[0][0]).toMatchObject({ channel: 'streamer', text: 'hola' });
    expect(other).toHaveBeenCalledOnce();
    expect(other.mock.calls[0][0]).toMatchObject({ channel: 'otro', text: 'chau' });
    expect(logger.warn).toHaveBeenCalledWith('Ignoring a chat message from a channel without a runtime: nadie');
  });

  it('joins and leaves channels while connected', async () => {
    await initialize();
    const [client] = clients();
    expect(client.join).not.toHaveBeenCalled();
    const other = vi.fn();
    connection.join('Otro', other);
    expect(client.join).toHaveBeenCalledWith('otro');
    expect(connection.channelCount).toBe(2);
    client.emit('message', '#otro', {}, 'hola', false);
    expect(other).toHaveBeenCalledOnce();

    connection.part('streamer');
    connection.part('nadie');
    expect(client.part).toHaveBeenCalledExactlyOnceWith('streamer');
    expect(connection.channelCount).toBe(1);
    client.emit('message', '#streamer', {}, 'chau', false);
    expect(onNewMessage).not.toHaveBeenCalled();
  });

  it('logs a channel it cannot join or leave', async () => {
    await initialize();
    const [client] = clients();
    client.join.mockRejectedValueOnce(new Error('No response from Twitch.'));
    connection.join('otro', vi.fn());
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Could not join the chat of otro:', new Error('No response from Twitch.')));
    client.part.mockRejectedValueOnce(new Error('No response from Twitch.'));
    connection.part('otro');
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Could not leave the chat of otro:', new Error('No response from Twitch.')));
  });

  it('disconnects for good when stopped', async () => {
    await initialize();
    const [client] = clients();
    await connection.stop();
    expect(client.disconnect).toHaveBeenCalled();
    expect(client.listenerCount('disconnected')).toBe(0);
    await connection.chat.say('streamer', 'hola');
    expect(client.say).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith('Twitch chat is not connected; the message was not sent.');
  });

  it('stops retrying a failing connection once stopped', async () => {
    tmi.failConnect.value = true;
    system.delay.mockImplementationOnce(async () => {
      await connection.stop();
      return undefined;
    });
    await initialize();
    await new Promise((resolve) => setImmediate(resolve));
    expect(clients()).toHaveLength(1);
  });
});
