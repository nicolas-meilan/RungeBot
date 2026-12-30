import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMockNetwork } from '../../helpers/network';
import { createTestChannel } from '../../helpers/app';
import logger from '@runge-bot/core/utils/logger';

type FakeSocket = import('node:events').EventEmitter & { url: string; send: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn> };
const sockets = vi.hoisted(() => [] as unknown[]);
vi.mock('ws', async () => {
  const { EventEmitter } = await import('node:events');
  class WebSocket extends EventEmitter {
    send = vi.fn();

    close = vi.fn();

    terminate = vi.fn();

    constructor(public url: string) {
      super();
      sockets.push(this);
    }
  }
  return { default: WebSocket, WebSocket };
});

const accessTokens = { get: vi.fn() };
const executeTwitchEvent = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@runge-bot/core/actions/eventActions', () => ({ default: executeTwitchEvent }));
const chatClient = { say: async () => undefined };

const network = useMockNetwork();
const SUBSCRIPTIONS_URL = 'https://api.twitch.tv/helix/eventsub/subscriptions';
const STREAMS_URL = 'https://api.twitch.tv/helix/streams';

let EventSubConnection: typeof import('@runge-bot/twitch/events').EventSubConnection;
let connection: InstanceType<typeof EventSubConnection>;
const registered: Record<string, unknown>[] = [];
const deleted: string[] = [];
let existingSubscriptions: Record<string, unknown>[] = [];
let live = false;
let streamReads = 0;
const channel = createTestChannel({ accessTokens });

const socket = (index = -1) => sockets.at(index) as FakeSocket;

const receive = async (frame: unknown, index = -1) => {
  socket(index).emit('message', Buffer.from(typeof frame === 'string' ? frame : JSON.stringify(frame)));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const welcome = (id = 'session-1', keepalive = 10) => ({
  metadata: { message_type: 'session_welcome' },
  payload: { session: { id, keepalive_timeout_seconds: keepalive } },
});
const keepalive = { metadata: { message_type: 'session_keepalive' }, payload: {} };
const sessionOf = (body: Record<string, unknown>) => (body.transport as { session_id: string }).session_id;

const notification = (type: string, event: unknown, messageId?: string) => ({
  metadata: { message_type: 'notification', ...(messageId ? { message_id: messageId } : {}) },
  payload: { subscription: { type }, event },
});

beforeEach(async () => {
  vi.resetModules();
  // The longest wait of each step; reconnectionDelays.test.ts checks how they spread.
  vi.spyOn(Math, 'random').mockReturnValue(1);
  sockets.splice(0);
  registered.splice(0);
  deleted.splice(0);
  existingSubscriptions = [];
  live = false;
  streamReads = 0;
  channel.stream.isOnline = false;
  executeTwitchEvent.mockClear();
  accessTokens.get.mockReset().mockResolvedValue('user-token');
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
  network.use(
    http.get(STREAMS_URL, () => {
      streamReads += 1;
      return HttpResponse.json({ data: live ? [{ started_at: '2026-01-01T00:00:00Z' }] : [] });
    }),
    http.get(SUBSCRIPTIONS_URL, ({ request }) => (
      request.headers.get('authorization') === 'Bearer user-token' && request.headers.get('client-id') === 'test-client-id'
        ? HttpResponse.json({ data: existingSubscriptions })
        : HttpResponse.json({}, { status: 401 })
    )),
    http.delete(SUBSCRIPTIONS_URL, ({ request }) => {
      deleted.push(new URL(request.url).searchParams.get('id') ?? '');
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(SUBSCRIPTIONS_URL, async ({ request }) => {
      const body = await request.json() as Record<string, unknown>;
      registered.push(body);
      return body.type === 'channel.raid'
        ? HttpResponse.json({ message: 'forbidden' }, { status: 403 })
        : HttpResponse.json({ data: [body] }, { status: 202 });
    }),
  );
  ({ EventSubConnection } = await import('@runge-bot/twitch/events'));
  connection = new EventSubConnection(channel, chatClient);
});

afterEach(() => {
  connection.stop();
  vi.useRealTimers();
  vi.mocked(Math.random).mockRestore();
});

describe('Twitch EventSub connection', () => {
  it('does nothing without broadcaster tokens', async () => {
    accessTokens.get.mockResolvedValue(undefined);
    await connection.start();
    expect(accessTokens.get).toHaveBeenCalledWith(channel.broadcaster);
    expect(sockets).toHaveLength(0);
  });

  it('deletes the old subscriptions of this channel before connecting', async () => {
    existingSubscriptions = [
      { id: 'a', type: 'channel.follow', condition: { broadcaster_user_id: '1001' } },
      { id: 'b', type: 'channel.raid', condition: { to_broadcaster_user_id: '1001' } },
      { id: 'c', type: 'channel.follow', condition: { moderator_user_id: '1001' } },
      { id: 'd', type: 'channel.follow', condition: { broadcaster_user_id: '999' } },
      { id: 'e', type: 'channel.ban', condition: { broadcaster_user_id: '1001' } },
    ];
    await connection.start();
    expect(deleted).toEqual(['a', 'b', 'c']);
    expect(logger.info).toHaveBeenCalledWith('Deleted subscription with ID: a');
    expect(socket().url).toBe('wss://eventsub.wss.twitch.tv/ws');
    socket().emit('open');
    expect(logger.info).toHaveBeenCalledWith('Twitch websocket connected');
  });

  it('keeps connecting when the old subscriptions cannot be listed', async () => {
    network.use(http.get(SUBSCRIPTIONS_URL, () => HttpResponse.json({}, { status: 500 })));
    await connection.start();
    expect(logger.error).toHaveBeenCalledWith('Error deleting existing subscriptions');
    expect(sockets).toHaveLength(1);
  });

  it('registers every subscription with the session id when Twitch welcomes the socket', async () => {
    await connection.start();
    await receive({ metadata: { message_type: 'session_welcome' }, payload: { session: { id: 'session-1' } } });
    await vi.waitFor(() => expect(registered).toHaveLength(10));
    expect(registered.map(({ type, version }) => `${type as string}@${version as string}`).sort()).toEqual([
      'channel.channel_points_custom_reward_redemption.add@1',
      'channel.cheer@1',
      'channel.follow@2',
      'channel.raid@1',
      'channel.subscribe@1',
      'channel.subscription.gift@1',
      'channel.subscription.message@1',
      'channel.update@2',
      'stream.offline@1',
      'stream.online@1',
    ]);
    const byType = new Map(registered.map((entry) => [entry.type, entry]));
    expect(byType.get('channel.follow')).toMatchObject({
      condition: { broadcaster_user_id: '1001', moderator_user_id: '1001' },
      transport: { method: 'websocket', session_id: 'session-1' },
    });
    expect(byType.get('channel.subscribe')?.condition).toEqual({ broadcaster_user_id: '1001' });
    expect(byType.get('channel.subscription.gift')?.condition).toEqual({ broadcaster_user_id: '1001' });
    expect(byType.get('channel.cheer')?.condition).toEqual({ broadcaster_user_id: '1001' });
    expect(byType.get('channel.channel_points_custom_reward_redemption.add')?.condition).toEqual({ broadcaster_user_id: '1001' });
    expect(byType.get('channel.raid')?.condition).toEqual({ to_broadcaster_user_id: '1001' });
    expect(byType.get('channel.update')?.condition).toEqual({ broadcaster_user_id: '1001' });
    expect(byType.get('stream.online')?.condition).toEqual({ broadcaster_user_id: '1001' });
    expect(byType.get('stream.offline')?.condition).toEqual({ broadcaster_user_id: '1001' });
    expect(logger.error).toHaveBeenCalledWith('Failed to register Twitch EventSub channel.raid: HTTP 403: forbidden');
  });

  it('answers PING with PONG', async () => {
    await connection.start();
    await receive({ type: 'PING' });
    expect(socket().send).toHaveBeenCalledWith(JSON.stringify({ type: 'PONG' }));
  });

  it('runs known notifications once per message id', async () => {
    await connection.start();
    await receive(notification('channel.follow', { user_name: 'Ana' }, 'm1'));
    await receive(notification('channel.follow', { user_name: 'Ana' }, 'm1'));
    await receive(notification('channel.follow', { user_name: 'Beto' }));
    await receive(notification('channel.follow', { user_name: 'Beto' }));
    const follow = (username: string, messageId?: string) => ({
      type: 'channel.follow',
      ...(messageId ? { messageId } : {}),
      username,
      message: '',
      rewardTitle: '',
      data: { user_name: username },
    });
    expect(executeTwitchEvent.mock.calls).toEqual([
      [{ chat: chatClient, channel, event: follow('Ana', 'm1') }],
      [{ chat: chatClient, channel, event: follow('Beto') }],
      [{ chat: chatClient, channel, event: follow('Beto') }],
    ]);
    expect(logger.info).toHaveBeenCalledWith('Received Twitch event channel.follow.');
  });

  it('forgets the oldest message ids after a thousand', async () => {
    await connection.start();
    for (let index = 0; index <= 1_000; index += 1) {
      socket().emit('message', Buffer.from(JSON.stringify(notification('channel.ban', {}, `id-${index}`))));
    }
    await receive(notification('channel.cheer', { bits: 1 }, 'id-0'));
    await receive(notification('channel.cheer', { bits: 1 }, 'id-1000'));
    expect(executeTwitchEvent).toHaveBeenCalledOnce();
  });

  it('ignores other message types and unknown subscriptions, and logs broken frames', async () => {
    await connection.start();
    await receive({ metadata: { message_type: 'session_keepalive' } });
    await receive(notification('channel.ban', {}));
    await receive('not json');
    expect(executeTwitchEvent).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(expect.stringMatching(/^Error processing Twitch websocket message: /));

    executeTwitchEvent.mockRejectedValueOnce(new Error('db down'));
    await receive(notification('channel.cheer', {}));
    expect(logger.error).toHaveBeenCalledWith('Error processing Twitch websocket message: db down');
    socket().emit('error', new Error('x'));
    expect(logger.error).toHaveBeenCalledWith('Error in webSocket');
  });

  it('keeps the message ids of each channel apart', async () => {
    const other = new EventSubConnection(createTestChannel({ name: 'other' }), chatClient);
    await connection.start();
    await other.start();
    await receive(notification('channel.follow', { user_name: 'Ana' }, 'm1'), 0);
    await receive(notification('channel.follow', { user_name: 'Ana' }, 'm1'), 1);
    expect(executeTwitchEvent).toHaveBeenCalledTimes(2);
  });
});

describe('a lost connection', () => {
  /** The time passes, letting the requests that it starts be answered. */
  const wait = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
  };
  const send = async (frame: unknown, target = socket()) => {
    target.emit('message', Buffer.from(JSON.stringify(frame)));
    await wait(0);
  };
  const waitForSockets = (count: number) => vi.waitFor(() => expect(sockets).toHaveLength(count));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  it('replaces a socket that stays open but silent, subscribes the new one, and sees that the stream is live', async () => {
    await connection.start();
    const hung = socket();
    await send(welcome());
    await vi.waitFor(() => expect(registered).toHaveLength(10));
    expect(streamReads).toBe(0);
    for (let beat = 0; beat < 12; beat += 1) {
      await wait(10_000);
      await send(keepalive);
    }
    expect(sockets).toHaveLength(1);

    live = true;
    await wait(19_999);
    expect(hung.terminate).not.toHaveBeenCalled();
    await wait(1);
    expect(hung.terminate).toHaveBeenCalledOnce();
    await wait(1_000);
    await waitForSockets(2);
    registered.splice(0);
    await send(welcome('session-2'));
    await vi.waitFor(() => expect(channel.stream.isOnline).toBe(true));
    expect(registered.map(sessionOf)).toEqual(Array(10).fill('session-2'));

    // What the dead socket still had to say comes to nothing, and the new one works.
    hung.emit('message', Buffer.from(JSON.stringify(notification('channel.raid', {}, 'old'))));
    hung.emit('close', 1006);
    await send(notification('channel.raid', { from_broadcaster_user_name: 'Ana' }, 'raid-1'));
    expect(executeTwitchEvent).toHaveBeenCalledOnce();
    await wait(5_000);
    expect(sockets).toHaveLength(2);
  });

  it('uses the keepalive time that Twitch announces, and any message counts', async () => {
    await connection.start();
    await send(welcome('session-1', 30));
    await wait(39_000);
    await send(notification('channel.ban', {}));
    await wait(39_999);
    expect(socket().terminate).not.toHaveBeenCalled();
    await wait(1);
    expect(socket().terminate).toHaveBeenCalledOnce();
  });

  it('gives up a socket that Twitch never welcomes', async () => {
    await connection.start();
    await wait(20_000);
    expect(socket().terminate).toHaveBeenCalledOnce();
    await wait(1_000);
    await waitForSockets(2);
  });

  it('never stops trying, waiting longer each time, and starts over after a connection that lasted', async () => {
    await connection.start();
    let count = 1;
    for (const delay of [1_000, 2_000, 5_000, 10_000, 20_000, 30_000, 60_000, 60_000, 60_000]) {
      socket().emit('close', 1006);
      await wait(delay - 1);
      expect(sockets).toHaveLength(count);
      await wait(1);
      count += 1;
      await waitForSockets(count);
    }

    await send(welcome());
    for (let beat = 0; beat < 6; beat += 1) {
      await wait(10_000);
      await send(keepalive);
    }
    socket().emit('close', 1006);
    await wait(1_000);
    await waitForSockets(count + 1);
  });

  it('brings the channels of a server back at different times after they all lose the connection at once', async () => {
    let next = 0;
    vi.mocked(Math.random).mockImplementation(() => (next++ % 50) / 50);
    const connections = Array.from({ length: 50 }, (_, index) => (
      new EventSubConnection(createTestChannel({ name: `channel${index}`, accessTokens }), chatClient)
    ));
    try {
      await Promise.all(connections.map((each) => each.start()));
      expect(sockets).toHaveLength(50);
      for (const each of [...sockets] as FakeSocket[]) each.emit('close', 1006);
      // Loading the token is the first thing each one does when its wait ends.
      accessTokens.get.mockClear();
      const came: number[] = [];
      for (const ms of [499, 100, 100, 100, 100, 100]) {
        await vi.advanceTimersByTimeAsync(ms);
        came.push(accessTokens.get.mock.calls.length);
      }
      expect(came).toEqual([0, 10, 20, 30, 40, 50]);
      await waitForSockets(100);
    } finally {
      for (const each of connections) each.stop();
    }
  });

  it('opens one connection when the socket fails and closes at once', async () => {
    await connection.start();
    socket().emit('error', new Error('x'));
    socket().emit('close', 1006);
    socket().emit('close', 1006);
    await wait(1_000);
    await waitForSockets(2);
    await wait(10_000);
    expect(sockets).toHaveLength(2);
  });

  it('believes a notification over the answer about the stream that was on its way', async () => {
    await connection.start();
    socket().emit('close', 1006);
    await wait(1_000);
    await waitForSockets(2);
    let answer: (() => void) | undefined;
    network.use(http.get(STREAMS_URL, async () => {
      await new Promise<void>((resolve) => { answer = resolve; });
      streamReads += 1;
      return HttpResponse.json({ data: [] });
    }));
    await send(welcome());
    await vi.waitFor(() => expect(answer).toBeDefined());
    await send(notification('stream.online', {}, 'online'));
    answer!();
    await vi.waitFor(() => expect(streamReads).toBe(1));
    await vi.waitFor(() => expect(channel.stream.isOnline).toBe(true));
  });

  it('asks again for a subscription that failed for a moment, not for one that Twitch refuses', async () => {
    const attempts: string[] = [];
    network.use(http.post(SUBSCRIPTIONS_URL, async ({ request }) => {
      const { type } = await request.json() as { type: string };
      attempts.push(type);
      if (type === 'channel.cheer') return HttpResponse.json({ message: 'no scope' }, { status: 403 });
      const failed = type === 'channel.raid' && attempts.filter((entry) => entry === type).length < 3;
      return HttpResponse.json({}, { status: failed ? 503 : 202 });
    }));
    await connection.start();
    await send(welcome());
    await vi.waitFor(() => expect(attempts).toHaveLength(10));
    await wait(2_000);
    await vi.waitFor(() => expect(attempts).toHaveLength(11));
    await send(keepalive);
    await wait(10_000);
    await vi.waitFor(() => expect(attempts).toHaveLength(12));
    expect(attempts.slice(10)).toEqual(['channel.raid', 'channel.raid']);
  });

  it('reconnects when the tokens cannot be loaded', async () => {
    accessTokens.get.mockRejectedValueOnce(new Error('network'));
    await connection.start();
    expect(sockets).toHaveLength(0);
    await wait(1_000);
    await waitForSockets(1);
  });

  it('closes the socket and never reconnects once stopped', async () => {
    await connection.start();
    const first = socket();
    connection.stop();
    expect(first.close).toHaveBeenCalledOnce();
    // Closing a socket that was still connecting emits an error.
    expect(() => first.emit('error', new Error('closed before the connection was established'))).not.toThrow();
    first.emit('close', 1006);
    await wait(120_000);
    expect(sockets).toHaveLength(1);
  });

  it('cancels a pending reconnection when stopped, also while it is loading the tokens', async () => {
    await connection.start();
    socket().emit('close', 1006);
    connection.stop();
    await wait(120_000);
    expect(sockets).toHaveLength(1);

    let load: (token: string) => void = () => undefined;
    accessTokens.get.mockImplementationOnce(() => new Promise((resolve) => { load = resolve; }));
    const starting = connection.start();
    connection.stop();
    load('user-token');
    await starting;
    await wait(120_000);
    expect(sockets).toHaveLength(1);
  });

  describe('when Twitch asks to move to another socket', () => {
    const NEXT_URL = 'wss://eventsub.wss.twitch.tv/ws?challenge=x&id=y';
    const reconnect = { metadata: { message_type: 'session_reconnect' }, payload: { session: { id: 'session-1', reconnect_url: NEXT_URL } } };
    const startMoving = async () => {
      await connection.start();
      const previous = socket();
      await send(welcome());
      await vi.waitFor(() => expect(registered).toHaveLength(10));
      await send(reconnect);
      expect(sockets).toHaveLength(2);
      return { previous, next: socket() };
    };

    it('keeps the current one until the next is welcomed, with its subscriptions and without repeating events', async () => {
      const { previous, next } = await startMoving();
      expect(next.url).toBe(NEXT_URL);
      await send(reconnect, previous);
      expect(sockets).toHaveLength(2);
      await send(notification('channel.raid', {}, 'raid-1'), previous);
      expect(previous.close).not.toHaveBeenCalled();

      await send(welcome('session-1'), next);
      expect(previous.close).toHaveBeenCalledOnce();
      previous.emit('close', 1000);
      await send(notification('channel.raid', {}, 'raid-1'), next);
      await send(notification('channel.raid', {}, 'raid-2'), next);
      expect(executeTwitchEvent).toHaveBeenCalledTimes(2);
      await wait(10_000);
      expect(sockets).toHaveLength(2);
      expect(registered).toHaveLength(10);
      expect(deleted).toEqual([]);

      next.emit('close', 1006);
      await wait(1_000);
      await waitForSockets(3);
      expect(socket().url).toBe('wss://eventsub.wss.twitch.tv/ws');
    });

    it('waits for the next one when the current one closes first', async () => {
      const { previous, next } = await startMoving();
      previous.emit('close', 4004);
      await wait(5_000);
      expect(sockets).toHaveLength(2);
      await send(welcome('session-1'), next);
      await send(notification('channel.raid', {}, 'raid-1'), next);
      expect(executeTwitchEvent).toHaveBeenCalledOnce();
    });

    it('starts a new connection only once both are lost', async () => {
      const { previous, next } = await startMoving();
      next.emit('close', 4007);
      await wait(5_000);
      expect(sockets).toHaveLength(2);
      previous.emit('close', 4004);
      await wait(1_000);
      await waitForSockets(3);
    });

    it('closes both when stopped', async () => {
      const { previous, next } = await startMoving();
      connection.stop();
      expect(previous.close).toHaveBeenCalledOnce();
      expect(next.close).toHaveBeenCalledOnce();
      await wait(120_000);
      expect(sockets).toHaveLength(2);
    });
  });
});
