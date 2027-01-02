import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, getBootedRepos, OWNER_USER_ID, getBootedServices } from '../../helpers/app';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import { createFakeChat, FakeChat } from '../../helpers/chat';
import { useMockNetwork } from '../../helpers/network';
import { toTwitchEvent } from '@runge-bot/twitch/eventSubMapper';

const overlay = vi.hoisted(() => ({ commandExecuted: vi.fn<(event: unknown) => Promise<void>>(async () => undefined) }));

const network = useMockNetwork();

type EventActions = typeof import('@runge-bot/core/actions/eventActions');
type ChatEvents = import('@runge-bot/core/domain/ports').Repositories['chatEvents'];
let executeTwitchEvent: EventActions['default'];
let events: ChatEvents;
let chat: FakeChat;
let channel: ChannelContext;

beforeEach(async () => {
  await bootApp();
  ({ default: executeTwitchEvent } = await import('@runge-bot/core/actions/eventActions'));
  events = getBootedRepos().chatEvents;
  chat = createFakeChat();
  channel = createTestChannel({ overlay });
  await getBootedServices().commands.addCommand(OWNER_USER_ID, ['gracias'], { response: 'Gracias {DATA.user_name}!' }, '');
});

const addEvent = (sourceType: 'eventsub' | 'powerup', key: string, action: string) => (
  getBootedServices().events.addEvent(OWNER_USER_ID, sourceType, key, action, '')
);

const runEvent = (subscriptionType: string, event?: unknown, messageId?: string) => (
  executeTwitchEvent({ chat: chat.client, channel, event: toTwitchEvent(subscriptionType, event, messageId) })
);

const lastNotification = () => overlay.commandExecuted.mock.calls.at(-1)?.[0] as unknown as Record<string, unknown>;

describe('Twitch events', () => {
  it('runs the configured action with the event data and notifies the overlay', async () => {
    await addEvent('eventsub', 'onsub', 'Gracias {USER.username} por el sub de {DATA.tier} ({EVENT_NAME} / {EVENT_TYPE})!');
    await runEvent('Channel.Subscribe', { user_name: 'Ana', tier: '1000' }, 'msg-1');
    expect(chat.messages()).toEqual(['Gracias Ana por el sub de 1000 (onsub / channel.subscribe)!']);
    expect(lastNotification()).toEqual({
      command: null,
      overlayTriggers: [{ sourceType: 'eventsub', eventKey: 'onsub' }],
      source: 'event',
      data: { user_name: 'Ana', tier: '1000' },
      user: { id: '', username: 'Ana', displayName: 'Ana' },
      commandValue: 'Ana',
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
    await runEvent('channel.raid', { from_broadcaster_user_name: 'Raider', viewers: 5 });
    await addEvent('eventsub', 'onbits', '{MESSAGE}|{VALUE}|{DATA.bits}');
    await runEvent('channel.cheer', { user_name: 'b', message: 'Cheer100 hola', bits: 100 });
    expect(chat.messages()).toEqual(['Raider trae gente: Raider', 'Cheer100 hola|Cheer100 hola|100']);
  });

  it('thanks the gift-sub giver by name and uses an anonymous fallback when Twitch omits the name', async () => {
    await addEvent('eventsub', 'ongift', '{if=({DATA.is_anonymous} == true / ¡Gracias, usuario anónimo, por regalar una suscripción! / {if=({DATA.user_name} == void / ¡Gracias, usuario anónimo, por regalar una suscripción! / {if=({DATA.user_name} == "" / ¡Gracias, usuario anónimo, por regalar una suscripción! / ¡Gracias {DATA.user_name} por regalar una suscripción!)})})}');
    await runEvent('channel.subscription.gift', { user_name: 'Ana', is_anonymous: false, total: 1 });
    await runEvent('channel.subscription.gift', { user_name: null, is_anonymous: true, total: 1 });
    await runEvent('channel.subscription.gift', { user_name: null, is_anonymous: false, total: 1 });
    await runEvent('channel.subscription.gift', { user_name: '', is_anonymous: false, total: 1 });
    expect(chat.messages()).toEqual([
      '¡Gracias Ana por regalar una suscripción!',
      '¡Gracias, usuario anónimo, por regalar una suscripción!',
      '¡Gracias, usuario anónimo, por regalar una suscripción!',
      '¡Gracias, usuario anónimo, por regalar una suscripción!',
    ]);
  });

  it('reports the command when the action calls one, without firing its overlay trigger', async () => {
    await addEvent('eventsub', 'onfollow', '{command=(!GRACIAS {DATA})}');
    await runEvent('channel.follow', { user_name: 'Beto' });
    expect(chat.messages()).toEqual(['Gracias Beto!']);
    expect(overlay.commandExecuted).toHaveBeenCalledTimes(1);
    expect(lastNotification()).toMatchObject({
      command: '!gracias',
      overlayTriggers: [{ sourceType: 'eventsub', eventKey: 'onfollow' }],
      response: 'Gracias Beto!',
    });
  });

  it('fires the command trigger once, as its own run, when the action uses withevent', async () => {
    await addEvent('eventsub', 'onfollow', '{withevent=(!gracias {DATA})}');
    await runEvent('channel.follow', { user_name: 'Beto' });
    expect(chat.messages()).toEqual(['Gracias Beto!']);
    const commandId = channel.repos.chatCommands.getChatCommand(OWNER_USER_ID, 'gracias')!.id;
    const notifications = overlay.commandExecuted.mock.calls.map(([event]) => event as Record<string, unknown>);
    expect(notifications).toHaveLength(2);
    expect(notifications[0]).toMatchObject({ command: '!gracias', source: 'command', overlayTriggers: [{ sourceType: 'command', commandId }], response: 'Gracias Beto!' });
    expect(notifications[1]).toMatchObject({ command: null, source: 'event', overlayTriggers: [{ sourceType: 'eventsub', eventKey: 'onfollow' }] });
  });

  it('updates the stream state on online and offline events, even without an action', async () => {
    const { lastActiveAt: before } = await getBootedServices().channels.getState(OWNER_USER_ID);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await runEvent('stream.online', {});
    expect(channel.stream.isOnline).toBe(true);
    // A stream keeps the channel active.
    expect((await getBootedServices().channels.getState(OWNER_USER_ID)).lastActiveAt).toBeGreaterThan(before);
    expect(lastNotification()).toMatchObject({ command: null, response: '', event: { key: 'onstreamonline', action: '' } });

    await addEvent('eventsub', 'onstreamoffline', 'Online: {STREAM_IS_ONLINE}');
    await runEvent('stream.offline');
    expect(channel.stream.isOnline).toBe(false);
    expect(chat.messages()).toEqual(['Online: false']);
  });

  it('ignores subscription types it does not know', async () => {
    await runEvent('channel.ban', { user_name: 'x' });
    expect(overlay.commandExecuted).not.toHaveBeenCalled();
  });

  it('says a public error and reports it when the action fails', async () => {
    // Stored as if !noexiste had been removed after the event was added.
    await events.addChatEvent(OWNER_USER_ID, { sourceType: 'eventsub', eventKey: 'ongift', action: '{command=(!noexiste)}', description: '' });
    await runEvent('channel.subscription.gift', { user_name: 'c' });
    expect(chat.messages()).toEqual(['Could not run the event action.']);
    expect(lastNotification()).toMatchObject({ command: null, endpointError: { message: 'Could not run the event action.' } });
  });

  it('includes the endpoint response in the notification', async () => {
    network.use(http.post('https://api.example.com/sub', async ({ request }) => HttpResponse.json({ received: await request.json() })));
    await getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', 'onsub', JSON.stringify({
      response: 'ok {ENDPOINT_RESPONSE.received.name}',
      request: { method: 'POST', url: 'https://api.example.com/sub', headers: {}, body: { name: '{DATA.user_name}' }, error: 'fail' },
    }), '');
    await runEvent('channel.subscribe', { user_name: 'Dani' });
    expect(chat.messages()).toEqual(['ok Dani']);
    expect(lastNotification()).toMatchObject({ endpointResponse: { received: { name: 'Dani' } } });
  });
});

describe('silent and delayed responses of event actions', () => {
  it('reports them in the event and sends the delayed message later', async () => {
    vi.useFakeTimers();
    try {
      await getBootedServices().commands.addCommand(OWNER_USER_ID, ['eventtts'], {
        response: '{silent=({VALUE})}{delay=(3 / leído)}',
      }, '', undefined, true);
      await addEvent('eventsub', 'onbits', '{command=(!eventtts {DATA})}');
      await runEvent('channel.cheer', { user_name: 'b', message: 'hola', bits: 100 });
      expect(lastNotification()).toMatchObject({
        command: '!eventtts',
        response: '',
        silentResponse: 'hola',
        delayedResponses: [{ delaySeconds: 3, text: 'leído' }],
      });
      expect(chat.messages()).toEqual([]);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(chat.messages()).toEqual(['leído']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Power Ups', () => {
  const redeem = (title: string, extra: Record<string, unknown> = {}) => runEvent(
    'channel.channel_points_custom_reward_redemption.add',
    { user_name: 'Eva', user_input: 'texto', reward: { title }, ...extra },
  );

  it('runs the action of the reward title, case-insensitively', async () => {
    await addEvent('powerup', 'hidratate', '{USER.username} pidió agua: {VALUE}');
    await redeem('  Hidratate ');
    expect(chat.messages()).toEqual(['Eva pidió agua: texto']);
    expect(lastNotification()).toMatchObject({
      event: { key: 'hidratate', sourceType: 'powerup', twitchSource: 'channel.channel_points_custom_reward_redemption.add', message: 'texto' },
    });
  });

  it('fires the overlay triggers of the reward and of every redemption', async () => {
    await redeem('Hidratate');
    expect(lastNotification()).toMatchObject({
      overlayTriggers: [
        { sourceType: 'powerup', eventKey: 'hidratate' },
        { sourceType: 'eventsub', eventKey: 'onpowerup' },
        { sourceType: 'eventsub', eventKey: 'onpowerupclaim' },
      ],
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
    await events.addChatEvent(OWNER_USER_ID, { sourceType: 'eventsub', eventKey: 'onpowerupclaim', action: '{command=(!noexiste)}', description: '' });
    await redeem('Premio');
    expect(chat.messages()).toEqual(['Premio!']);
  });

  it('ignores redemptions without a title', async () => {
    await redeem('');
    expect(overlay.commandExecuted).not.toHaveBeenCalled();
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
    await runEvent('channel.subscribe', {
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
    await runEvent('channel.subscribe', 'not an object');
    expect(chat.messages()).toEqual(['Hola .']);
    expect(lastNotification()).toMatchObject({ data: {} });
  });
});

describe('the wait of an event', () => {
  const save = (eventKey: string, action: string, cooldownSeconds: number | null, sourceType: 'eventsub' | 'powerup' = 'eventsub') => (
    getBootedServices().events.addEvent(OWNER_USER_ID, sourceType, eventKey, action, '', undefined, cooldownSeconds)
  );

  it('does nothing in the chat until it passes, and still tells the overlay', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await save('onfollow', 'Hola', 60);
    await runEvent('channel.follow', { user_name: 'a' });
    await runEvent('channel.follow', { user_name: 'b' });
    expect(chat.messages()).toEqual(['Hola']);
    expect(overlay.commandExecuted).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    await runEvent('channel.follow', { user_name: 'c' });
    expect(chat.messages()).toEqual(['Hola', 'Hola']);
    vi.useRealTimers();
  });

  it('counts the one of the stream start from the cut', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await save('onstreamonline', 'En vivo', 900);
    await runEvent('stream.online', {});
    vi.advanceTimersByTime(7_200_000);
    await runEvent('stream.offline', {});
    vi.advanceTimersByTime(60_000);
    await runEvent('stream.online', {});
    expect(chat.messages()).toEqual(['En vivo']);
    await runEvent('stream.offline', {});
    vi.advanceTimersByTime(900_000);
    await runEvent('stream.online', {});
    expect(chat.messages()).toEqual(['En vivo', 'En vivo']);
    vi.useRealTimers();
  });

  it('is kept when a save does not say it, and removed with null', async () => {
    await save('onfollow', 'Hola', 30);
    await addEvent('eventsub', 'onfollow', 'Chau');
    await expect(events.getChatEvent(OWNER_USER_ID, 'eventsub', 'onfollow')).resolves.toMatchObject({ action: 'Chau', cooldownSeconds: 30 });
    await save('onfollow', 'Chau', null);
    await expect(events.getChatEvent(OWNER_USER_ID, 'eventsub', 'onfollow')).resolves.not.toHaveProperty('cooldownSeconds');
    await expect(save('onfollow', 'Chau', 86_401)).rejects.toThrow('The wait must be');
  });
});
