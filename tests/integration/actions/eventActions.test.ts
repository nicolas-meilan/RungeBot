import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, OWNER_ID } from '../../helpers/app';
import { createFakeChat, FakeChat } from '../../helpers/chat';
import { useMockNetwork } from '../../helpers/network';

const botEvents = vi.hoisted(() => ({ sendEventCommandExecuted: vi.fn<(event: unknown) => Promise<void>>(async () => undefined) }));
vi.mock('../../../src/services/botEvents', () => botEvents);
vi.mock('../../../src/services/twitch/auth', () => ({ getBotTokens: vi.fn(), getBroadcastTokens: vi.fn() }));

const network = useMockNetwork();

type EventActions = typeof import('../../../src/actions/eventActions');
type ChatEvents = typeof import('../../../src/db/chatEvents');
type StreamModule = typeof import('../../../src/Stream');
let executeTwitchEvent: EventActions['default'];
let events: ChatEvents;
let Stream: StreamModule['default'];
let chat: FakeChat;

beforeEach(async () => {
  const { chatCommands } = await bootApp();
  ({ default: executeTwitchEvent } = await import('../../../src/actions/eventActions'));
  events = await import('../../../src/db/chatEvents');
  ({ default: Stream } = await import('../../../src/Stream'));
  Stream.shared.isOnline = false;
  chat = createFakeChat();
  await chatCommands.addChatCommand(OWNER_ID, 'streamer', ['gracias'], { response: 'Gracias {DATA.user_name}!' }, '');
});

const addEvent = (sourceType: 'eventsub' | 'powerup', key: string, action: string) => (
  events.addChatEvent(OWNER_ID, sourceType, key, action, '')
);

const lastNotification = () => botEvents.sendEventCommandExecuted.mock.calls.at(-1)?.[0] as unknown as Record<string, unknown>;

describe('Twitch events', () => {
  it('runs the configured action with the event data and notifies the overlay', async () => {
    await addEvent('eventsub', 'onsub', 'Gracias {USER.username} por el sub de {DATA.tier} ({EVENT_NAME} / {EVENT_TYPE})!');
    await executeTwitchEvent({
      chat: chat.client,
      subscriptionType: 'Channel.Subscribe',
      event: { user_name: 'Ana', tier: '1000' },
      messageId: 'msg-1',
    });
    expect(chat.messages()).toEqual(['Gracias Ana por el sub de 1000 (onsub / channel.subscribe)!']);
    expect(lastNotification()).toEqual({
      command: null,
      source: 'event',
      data: { user_name: 'Ana', tier: '1000' },
      response: 'Gracias Ana por el sub de 1000 (onsub / channel.subscribe)!',
      event: {
        key: 'onsub',
        sourceType: 'eventsub',
        twitchSource: 'channel.subscribe',
        action: 'Gracias {USER.username} por el sub de {DATA.tier} ({EVENT_NAME} / {EVENT_TYPE})!',
        username: 'Ana',
        message: '',
        messageId: 'msg-1',
      },
    });
  });

  it('uses the raider, the message, and VALUE fallbacks', async () => {
    await addEvent('eventsub', 'onraid', '{USER.displayName} trae gente: {VALUE}');
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'channel.raid', event: { from_broadcaster_user_name: 'Raider', viewers: 5 } });
    await addEvent('eventsub', 'onbits', '{MESSAGE}|{VALUE}|{DATA.bits}');
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'channel.cheer', event: { user_name: 'b', message: 'Cheer100 hola', bits: 100 } });
    expect(chat.messages()).toEqual(['Raider trae gente: Raider', 'Cheer100 hola|Cheer100 hola|100']);
  });

  it('reports the command when the action calls one', async () => {
    await addEvent('eventsub', 'onfollow', '{command=(!GRACIAS {DATA})}');
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'channel.follow', event: { user_name: 'Beto' } });
    expect(chat.messages()).toEqual(['Gracias Beto!']);
    expect(lastNotification()).toMatchObject({ command: '!gracias', response: 'Gracias Beto!' });
  });

  it('updates the stream state on online and offline events, even without an action', async () => {
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'stream.online', event: {} });
    expect(Stream.shared.isOnline).toBe(true);
    expect(lastNotification()).toMatchObject({ command: null, response: '', event: { key: 'onstreamonline', action: '' } });

    await addEvent('eventsub', 'onstreamoffline', 'Online: {STREAM_IS_ONLINE}');
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'stream.offline' });
    expect(Stream.shared.isOnline).toBe(false);
    expect(chat.messages()).toEqual(['Online: false']);
  });

  it('ignores subscription types it does not know', async () => {
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'channel.ban', event: { user_name: 'x' } });
    expect(botEvents.sendEventCommandExecuted).not.toHaveBeenCalled();
  });

  it('says a public error and reports it when the action fails', async () => {
    await addEvent('eventsub', 'ongift', '{command=(!noexiste)}');
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'channel.subscription.gift', event: { user_name: 'c' } });
    expect(chat.messages()).toEqual(['Could not run the event action.']);
    expect(lastNotification()).toMatchObject({ command: null, endpointError: { message: 'Could not run the event action.' } });
  });

  it('includes the endpoint response in the notification', async () => {
    network.use(http.post('https://api.example.com/sub', async ({ request }) => HttpResponse.json({ received: await request.json() })));
    await events.addChatEvent(OWNER_ID, 'eventsub', 'onsub', JSON.stringify({
      response: 'ok {ENDPOINT_RESPONSE.received.name}',
      request: { method: 'POST', url: 'https://api.example.com/sub', headers: {}, body: { name: '{DATA.user_name}' }, error: 'fail' },
    }), '');
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'channel.subscribe', event: { user_name: 'Dani' } });
    expect(chat.messages()).toEqual(['ok Dani']);
    expect(lastNotification()).toMatchObject({ endpointResponse: { received: { name: 'Dani' } } });
  });
});

describe('Power Ups', () => {
  const redeem = (title: string, extra: Record<string, unknown> = {}) => executeTwitchEvent({
    chat: chat.client,
    subscriptionType: 'channel.channel_points_custom_reward_redemption.add',
    event: { user_name: 'Eva', user_input: 'texto', reward: { title }, ...extra },
  });

  it('runs the action of the reward title, case-insensitively', async () => {
    await addEvent('powerup', 'hidratate', '{USER.username} pidió agua: {VALUE}');
    await redeem('  Hidratate ');
    expect(chat.messages()).toEqual(['Eva pidió agua: texto']);
    expect(lastNotification()).toMatchObject({
      event: { key: 'hidratate', sourceType: 'powerup', twitchSource: 'channel.channel_points_custom_reward_redemption.add', message: 'texto' },
    });
  });

  it('falls back to onpowerup when the reward has no action', async () => {
    await addEvent('eventsub', 'onpowerup', 'Canje genérico: {DATA.reward.title}');
    await redeem('Otro');
    expect(chat.messages()).toEqual(['Canje genérico: Otro']);
  });

  it('runs onpowerupclaim before the reward action, and keeps going when the claim fails', async () => {
    await addEvent('eventsub', 'onpowerupclaim', 'Canjeado por {USER.username}');
    await addEvent('powerup', 'premio', 'Premio!');
    await redeem('Premio');
    expect(chat.messages()).toEqual(['Canjeado por Eva', 'Premio!']);
    expect(lastNotification()).toMatchObject({ response: 'Canjeado por Eva | Premio!' });

    chat.clear();
    await events.addChatEvent(OWNER_ID, 'eventsub', 'onpowerupclaim', '{command=(!noexiste)}', '');
    await redeem('Premio');
    expect(chat.messages()).toEqual(['Premio!']);
  });

  it('ignores redemptions without a title', async () => {
    await redeem('');
    expect(botEvents.sendEventCommandExecuted).not.toHaveBeenCalled();
  });
});

describe('event data sanitization', () => {
  it('drops secret fields, redacts secrets in text, and limits sizes', async () => {
    await addEvent('eventsub', 'onsub', 'ok');
    const deep: Record<string, unknown> = {};
    let cursor = deep;
    for (let level = 0; level < 12; level += 1) {
      cursor.next = {};
      cursor = cursor.next as Record<string, unknown>;
    }
    await executeTwitchEvent({
      chat: chat.client,
      subscriptionType: 'channel.subscribe',
      event: {
        user_name: 'Ana',
        access_token: 'secret',
        apiKey: 'secret',
        nested: { Password: 'x', keep: 'Bearer abc.def=  y API_KEY=123 @@@hola' },
        long: 'a'.repeat(5_000),
        list: Array.from({ length: 60 }, (_, index) => index),
        notFinite: Number.POSITIVE_INFINITY,
        nothing: null,
        flag: true,
        callback: () => 'x',
        deep,
      },
    });
    const { data } = lastNotification() as { data: Record<string, unknown> };
    expect(data).not.toHaveProperty('access_token');
    expect(data).not.toHaveProperty('apiKey');
    expect(data.nested).toEqual({ keep: 'Bearer [redacted]  y API_KEY=[redacted] @hola' });
    expect((data.long as string)).toHaveLength(4_000);
    expect(data.list).toHaveLength(50);
    expect(data.notFinite).toBeUndefined();
    expect(data.nothing).toBeNull();
    expect(data.flag).toBe(true);
    expect(data.callback).toBeUndefined();
    expect(JSON.stringify(data.deep)).toContain('"[truncated]"');
  });

  it('treats non-object events as empty data', async () => {
    await addEvent('eventsub', 'onsub', 'Hola {USER.username}.');
    await executeTwitchEvent({ chat: chat.client, subscriptionType: 'channel.subscribe', event: 'not an object' });
    expect(chat.messages()).toEqual(['Hola .']);
    expect(lastNotification()).toMatchObject({ data: {} });
  });
});
