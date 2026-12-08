import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMockNetwork } from '../../helpers/network';
import { createTestChannel } from '../../helpers/app';
import logger from '@runge-bot/core/utils/logger';

type FakeSocket = import('node:events').EventEmitter & { url: string; send: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
const sockets = vi.hoisted(() => [] as unknown[]);
vi.mock('ws', async () => {
  const { EventEmitter } = await import('node:events');
  class WebSocket extends EventEmitter {
    send = vi.fn();

    close = vi.fn();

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

let EventSubConnection: typeof import('@runge-bot/twitch/events').EventSubConnection;
let connection: InstanceType<typeof EventSubConnection>;
const registered: Record<string, unknown>[] = [];
const deleted: string[] = [];
let existingSubscriptions: Record<string, unknown>[] = [];
const channel = createTestChannel({ accessTokens });

const socket = (index = -1) => sockets.at(index) as FakeSocket;

const receive = async (frame: unknown, index = -1) => {
  socket(index).emit('message', Buffer.from(typeof frame === 'string' ? frame : JSON.stringify(frame)));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const notification = (type: string, event: unknown, messageId?: string) => ({
  metadata: { message_type: 'notification', ...(messageId ? { message_id: messageId } : {}) },
  payload: { subscription: { type }, event },
});

beforeEach(async () => {
  vi.resetModules();
  sockets.splice(0);
  registered.splice(0);
  deleted.splice(0);
  existingSubscriptions = [];
  executeTwitchEvent.mockClear();
  accessTokens.get.mockReset().mockResolvedValue('user-token');
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
  network.use(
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
  vi.useRealTimers();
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
    await vi.waitFor(() => expect(registered).toHaveLength(9));
    expect(registered.map(({ type, version }) => `${type as string}@${version as string}`).sort()).toEqual([
      'channel.channel_points_custom_reward_redemption.add@1',
      'channel.cheer@1',
      'channel.follow@2',
      'channel.raid@1',
      'channel.subscribe@1',
      'channel.subscription.gift@1',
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

describe('reconnection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  it('reconnects ten seconds after the socket closes, and logs expired tokens', async () => {
    await connection.start();
    socket().emit('close', 4004);
    expect(logger.error).toHaveBeenCalledWith('Token expired');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(logger.info).toHaveBeenCalledWith('Reconnecting websocket...');
    await vi.waitFor(() => expect(sockets).toHaveLength(2));
  });

  it('stops after three reconnections without messages, and counts again after a message', async () => {
    await connection.start();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      socket().emit('close', 1006);
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.waitFor(() => expect(sockets).toHaveLength(attempt + 1));
    }
    socket().emit('close', 1006);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(logger.error).toHaveBeenCalledWith('Error connecting websocket');
    expect(sockets).toHaveLength(4);

    socket().emit('message', Buffer.from('{}'));
    socket().emit('close', 1006);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(sockets).toHaveLength(5));
  });

  it('closes the socket and never reconnects once stopped', async () => {
    await connection.start();
    const first = socket();
    connection.stop();
    expect(first.close).toHaveBeenCalledOnce();
    first.emit('close', 1006);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets).toHaveLength(1);
  });

  it('cancels a pending reconnection when stopped', async () => {
    await connection.start();
    socket().emit('close', 1006);
    connection.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sockets).toHaveLength(1);
    expect(logger.info).not.toHaveBeenCalledWith('Reconnecting websocket...');
  });

  it('reconnects when the tokens cannot be loaded', async () => {
    accessTokens.get.mockRejectedValueOnce(new Error('db'));
    await connection.start();
    expect(sockets).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
  });
});
