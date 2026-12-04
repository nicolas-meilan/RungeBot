import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMockNetwork } from '../../helpers/network';
import { createTestChannel } from '../../helpers/app';
import logger from '../../../src/utils/logger';

type FakeSocket = import('node:events').EventEmitter & { url: string; send: ReturnType<typeof vi.fn> };
const sockets = vi.hoisted(() => [] as unknown[]);
vi.mock('ws', async () => {
  const { EventEmitter } = await import('node:events');
  class WebSocket extends EventEmitter {
    send = vi.fn();

    constructor(public url: string) {
      super();
      sockets.push(this);
    }
  }
  return { default: WebSocket, WebSocket };
});

const auth = vi.hoisted(() => ({ getBroadcastTokens: vi.fn() }));
vi.mock('../../../src/services/twitch/auth', () => auth);
const executeTwitchEvent = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../../src/actions/eventActions', () => ({ default: executeTwitchEvent }));
const chatClient = vi.hoisted(() => ({ say: () => undefined }));
vi.mock('../../../src/services/twitch/TwitchChatService', () => ({ default: { chat: chatClient } }));

const network = useMockNetwork();
const SUBSCRIPTIONS_URL = 'https://api.twitch.tv/helix/eventsub/subscriptions';

let connectToEvents: typeof import('../../../src/services/twitch/events').default;
const registered: Record<string, unknown>[] = [];
const deleted: string[] = [];
let existingSubscriptions: Record<string, unknown>[] = [];
const channel = createTestChannel();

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
  auth.getBroadcastTokens.mockReset().mockResolvedValue({ access_token: 'user-token', refresh_token: 'r' });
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
  ({ default: connectToEvents } = await import('../../../src/services/twitch/events'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Twitch EventSub connection', () => {
  it('does nothing without broadcaster tokens', async () => {
    auth.getBroadcastTokens.mockResolvedValue(undefined);
    await connectToEvents(channel);
    expect(auth.getBroadcastTokens).toHaveBeenCalledWith(channel.repos, { avoidLogin: true });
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
    await connectToEvents(channel);
    expect(deleted).toEqual(['a', 'b', 'c']);
    expect(logger.info).toHaveBeenCalledWith('Deleted subscription with ID: a');
    expect(socket().url).toBe('wss://eventsub.wss.twitch.tv/ws');
    socket().emit('open');
    expect(logger.info).toHaveBeenCalledWith('Twitch websocket connected');
  });

  it('keeps connecting when the old subscriptions cannot be listed', async () => {
    network.use(http.get(SUBSCRIPTIONS_URL, () => HttpResponse.json({}, { status: 500 })));
    await connectToEvents(channel);
    expect(logger.error).toHaveBeenCalledWith('Error deleting existing subscriptions');
    expect(sockets).toHaveLength(1);
  });

  it('registers every subscription with the session id when Twitch welcomes the socket', async () => {
    await connectToEvents(channel);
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
    expect(registered[0]).toMatchObject({
      condition: { to_broadcaster_user_id: '1001', broadcaster_user_id: '1001', moderator_user_id: '1001' },
      transport: { method: 'websocket', session_id: 'session-1' },
    });
    expect(logger.error).toHaveBeenCalledWith('Error on register channel.raid websocket, try to add bot user as moderator');
  });

  it('answers PING with PONG', async () => {
    await connectToEvents(channel);
    await receive({ type: 'PING' });
    expect(socket().send).toHaveBeenCalledWith(JSON.stringify({ type: 'PONG' }));
  });

  it('runs known notifications once per message id', async () => {
    await connectToEvents(channel);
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
    await connectToEvents(channel);
    for (let index = 0; index <= 1_000; index += 1) {
      socket().emit('message', Buffer.from(JSON.stringify(notification('channel.ban', {}, `id-${index}`))));
    }
    await receive(notification('channel.cheer', { bits: 1 }, 'id-0'));
    await receive(notification('channel.cheer', { bits: 1 }, 'id-1000'));
    expect(executeTwitchEvent).toHaveBeenCalledOnce();
  });

  it('ignores other message types and unknown subscriptions, and logs broken frames', async () => {
    await connectToEvents(channel);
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
});

describe('reconnection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
  });

  it('reconnects ten seconds after the socket closes, and logs expired tokens', async () => {
    await connectToEvents(channel);
    socket().emit('close', 4004);
    expect(logger.error).toHaveBeenCalledWith('Token expired');
    await vi.advanceTimersByTimeAsync(9_999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(logger.info).toHaveBeenCalledWith('Reconnecting websocket...');
    await vi.waitFor(() => expect(sockets).toHaveLength(2));
  });

  it('stops after three reconnections without messages, and counts again after a message', async () => {
    await connectToEvents(channel);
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

  it('reconnects when the tokens cannot be loaded', async () => {
    auth.getBroadcastTokens.mockRejectedValueOnce(new Error('db'));
    await connectToEvents(channel);
    expect(sockets).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(sockets).toHaveLength(1));
  });
});
