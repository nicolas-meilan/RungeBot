import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { WebSocket as WsClient, WebSocketServer as WsServer } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@runge-bot/core/utils/logger';
import type { BotEventsServerOptions } from '../../../apps/server/src/services/botEvents';

const servers = vi.hoisted(() => ({ list: [] as WsServer[] }));

vi.mock('ws', async (importOriginal) => {
  const original = await importOriginal<typeof import('ws')>();
  class TrackedWebSocketServer extends original.WebSocketServer {
    constructor(...args: ConstructorParameters<typeof original.WebSocketServer>) {
      super(...args);
      servers.list.push(this);
    }
  }
  return { ...original, default: original.WebSocket, WebSocket: original.WebSocket, WebSocketServer: TrackedWebSocketServer };
});

const { WebSocket } = await vi.importActual<typeof import('ws')>('ws');

type BotEventsModule = typeof import('../../../apps/server/src/services/botEvents');
type CommandEvent = import('@runge-bot/core/domain/channel').CommandExecutedEvent;
type Preview = import('@runge-bot/contracts/overlay').OverlayPreview;
type TriggerRef = import('@runge-bot/core/domain/overlay').OverlayTriggerRef;
type FiredTrigger = import('@runge-bot/core/domain/overlay').OverlayFiredTrigger;
let server: InstanceType<BotEventsModule['BotEventsServer']>;
let httpServer: http.Server | undefined;
const clients: WsClient[] = [];

const TOKEN_A = 'a'.repeat(43);
const TOKEN_B = 'b'.repeat(43);
/** Overlay token of each channel, by channel ID, as the channel repository would return it. */
const channelTokens = new Map<number, string>();
const channels = {
  getChannelIdByOverlayToken: vi.fn(async (token: string) => (
    [...channelTokens].find(([, channelToken]) => channelToken === token)?.[0]
  )),
  getOverlayToken: vi.fn(async (channelId: number) => channelTokens.get(channelId)),
};

/** Attaches a new overlay events server to an HTTP server on a free port. */
/** The enabled triggers of the overlay repository: none, or by default every fired one. */
/** Stored triggers as the repository returns them: an ID each and, unless given, no cooldown. */
const stored = (refs: TriggerRef[], cooldownSeconds = 0): FiredTrigger[] => refs.map((ref, index) => ({ ...ref, id: index + 1, cooldownSeconds }));
const noTriggers = { findEnabledTriggers: async (): Promise<FiredTrigger[]> => [] };
const allTriggers = { findEnabledTriggers: async (_channelId: number, refs: TriggerRef[]): Promise<FiredTrigger[]> => stored(refs) };

const startServer = async (
  overlay: { findEnabledTriggers: (channelId: number, refs: TriggerRef[]) => Promise<FiredTrigger[]> } = allTriggers,
  options: BotEventsServerOptions = {},
) => {
  vi.resetModules();
  const { BotEventsServer } = await import('../../../apps/server/src/services/botEvents');
  server = new BotEventsServer(channels, overlay, options);
  httpServer = http.createServer((_req, res) => { res.statusCode = 404; res.end(); });
  await new Promise<void>((resolve) => { httpServer!.listen(0, '127.0.0.1', resolve); });
  server.attach(httpServer);
};

beforeEach(() => {
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
  channelTokens.clear();
  channelTokens.set(1, TOKEN_A);
  channelTokens.set(2, TOKEN_B);
});

afterEach(async () => {
  clients.splice(0).forEach((client) => client.terminate());
  await server?.stop();
  servers.list.splice(0);
  await new Promise((resolve) => { if (httpServer?.listening) httpServer.close(resolve); else resolve(undefined); });
  httpServer = undefined;
});


type Connection = { client: WsClient; messages: () => Record<string, unknown>[]; closed: Promise<number> };

const open = async (path: string): Promise<Connection> => {
  const { port } = httpServer!.address() as AddressInfo;
  const received: Record<string, unknown>[] = [];
  const client = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  clients.push(client);
  client.on('message', (data) => received.push(JSON.parse(data.toString())));
  const closed = new Promise<number>((resolve) => client.once('close', resolve));
  await new Promise((resolve, reject) => { client.once('open', resolve); client.once('error', reject); });
  return { client, messages: () => received, closed };
};

const connectedCount = () => vi.mocked(logger.info).mock.calls.filter(([text]) => String(text) === 'Overlay connected.').length;

/** Opens an overlay with a known token and waits until the server registers it. */
const connect = async (token: string): Promise<Connection> => {
  const before = connectedCount();
  const connection = await open(`/events/${token}`);
  await vi.waitFor(() => expect(connectedCount()).toBe(before + 1));
  return connection;
};

const commandEvent = (overrides: Partial<CommandEvent> = {}): CommandEvent => ({
  command: '!hola',
  source: 'chat',
  data: { user: 'ana' },
  response: 'Hola ana',
  overlayTriggers: [{ sourceType: 'command', commandId: 1 }],
  ...overrides,
});

const overlayPreview: Preview = {
  type: 'RUNGE_OVERLAY_PREVIEW',
  config: {
    width: 1920,
    height: 1080,
    triggers: [{
      key: 'command:1', trigger: { sourceType: 'command', commandId: 1 }, enabled: true, elements: [],
    }],
  },
  event: { type: 'COMMAND_EXECUTED', value: { overlayTriggers: ['command:1'] } },
};

describe('bot events server', () => {
  it('starts nothing until asked', async () => {
    vi.resetModules();
    const { BotEventsServer } = await import('../../../apps/server/src/services/botEvents');
    new BotEventsServer(channels, noTriggers);
    expect(servers.list).toEqual([]);
  });

  it('accepts overlays at the path of a known overlay token, on the port of the HTTP server', async () => {
    await startServer();
    expect(servers.list).toHaveLength(1);
    expect(logger.info).toHaveBeenCalledWith('Overlay events WebSocket ready at /events/<overlay token>.');
    await connect(TOKEN_A);
    expect(channels.getChannelIdByOverlayToken).toHaveBeenCalledWith(TOKEN_A);
  });

  it.each([
    ['an unknown token', `/events/${'c'.repeat(43)}`],
    ['no token', '/events/'],
    ['another path', '/'],
  ])('closes connections with %s', async (_case, path) => {
    await startServer();
    const { closed } = await open(path);
    await expect(closed).resolves.toBe(1008);
    expect(logger.error).toHaveBeenCalledWith('Overlay connection with an unknown token. Disconnecting.');
  });

  it('sends sanitized command events to the overlay of the channel', async () => {
    await startServer();
    const { messages } = await connect(TOKEN_A);
    await server.sendCommandExecuted(1, commandEvent({
      command: '!hola\u0007',
      data: {
        user: '  ana  ',
        token: 'secret',
        email: 'ana@example.com',
        refresh: 'r',
        nested: { header: 'Authorization: abc', note: 'Bearer abc.def==' },
        values: Array.from({ length: 40 }, (_, index) => index),
        infinite: Number.NEGATIVE_INFINITY,
        nothing: null,
        fn: () => 1,
      },
      response: `ok\n${'x'.repeat(3000)}`,
      endpointResponse: { client_secret: 'x', ok: true },
      endpointError: { message: 'API_KEY=123' },
      event: {
        key: 'onsub', sourceType: 'eventsub', twitchSource: 'channel.subscribe', action: 'x', username: 'ana', message: '',
      },
    }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    const [{ type, key, value }] = messages() as [{ type: string; key: string; value: Record<string, unknown> }];
    expect(type).toBe('COMMAND_EXECUTED');
    expect(key).toBe('!hola');
    expect(value.source).toBe('chat');
    expect(value.data).toEqual({
      user: 'ana',
      nested: { header: 'Authorization=[redacted]', note: 'Bearer [redacted]' },
      values: Array.from({ length: 30 }, (_, index) => index),
      nothing: null,
    });
    expect(value.response).toHaveLength(2000);
    expect((value.response as string).startsWith('okxxx')).toBe(true);
    expect(value.endpointResponse).toEqual({ ok: true });
    expect(value.endpointError).toEqual({ message: 'API_KEY=[redacted]' });
    expect(value.event).toMatchObject({ key: 'onsub', sourceType: 'eventsub' });
    expect(logger.info).toHaveBeenCalledWith('Overlay event sent: !hola (chat) to 1 overlay(s).');
  });

  it('names only the enabled triggers of the channel, by their keys', async () => {
    const findEnabledTriggers = vi.fn(async (_channelId: number, refs: TriggerRef[]) => stored(refs.filter((ref) => ref.sourceType === 'command')));
    await startServer({ findEnabledTriggers });
    const { messages } = await connect(TOKEN_A);
    const fired: TriggerRef[] = [{ sourceType: 'command', commandId: 42 }, { sourceType: 'eventsub', eventKey: 'onraid' }];
    await server.sendCommandExecuted(1, commandEvent({ command: '!followacho', overlayTriggers: fired }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(findEnabledTriggers).toHaveBeenCalledWith(1, fired);
    expect(messages()[0]!.value).toMatchObject({ overlayTriggers: ['command:42'] });
    expect(messages()[0]!.value).not.toHaveProperty('commandId');
  });

  it('sends nothing when the event fires no enabled trigger, but still closes overlays of a regenerated token', async () => {
    await startServer(noTriggers);
    const { messages, closed } = await connect(TOKEN_A);
    await server.sendCommandExecuted(1, commandEvent());
    expect(logger.info).toHaveBeenCalledWith('No overlay trigger for !hola. Command event not sent.');
    channelTokens.set(1, 'regenerated-token');
    await server.sendCommandExecuted(1, commandEvent());
    expect(await closed).toBe(1008);
    expect(messages()).toEqual([]);
  });

  it('holds back the alerts of a trigger during its cooldown, whoever fires it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await startServer({ findEnabledTriggers: async (_channelId, refs) => stored(refs, 30) });
      const { messages } = await connect(TOKEN_A);
      const fired: TriggerRef[] = [{ sourceType: 'command', commandId: 42 }];
      await server.sendCommandExecuted(1, commandEvent({ overlayTriggers: fired }));
      await vi.waitFor(() => expect(messages()).toHaveLength(1));
      vi.advanceTimersByTime(29_000);
      await server.sendCommandExecuted(1, commandEvent({ overlayTriggers: fired, user: { id: '9', username: 'otra', displayName: 'Otra', isBroadcaster: false, isMod: false, isVip: false, isSubscriber: false } }));
      expect(logger.info).toHaveBeenCalledWith('Overlay trigger in cooldown for !hola. Command event not sent.');
      vi.advanceTimersByTime(1_000);
      await server.sendCommandExecuted(1, commandEvent({ overlayTriggers: fired }));
      await vi.waitFor(() => expect(messages()).toHaveLength(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells of every run and of each alert that reached an overlay, for the usage counters', async () => {
    const onCommandExecuted = vi.fn();
    const onOverlayAlert = vi.fn();
    await startServer(allTriggers, { onCommandExecuted, onOverlayAlert });
    await server.sendCommandExecuted(1, commandEvent());
    expect(onCommandExecuted).toHaveBeenCalledOnce();
    expect(onOverlayAlert).not.toHaveBeenCalled();

    const { messages } = await connect(TOKEN_A);
    await server.sendCommandExecuted(1, commandEvent());
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(onOverlayAlert).toHaveBeenCalledExactlyOnceWith(1);
    expect(onCommandExecuted).toHaveBeenCalledTimes(2);
  });

  it('sends events without a command, named by their event key', async () => {
    await startServer();
    const { messages } = await connect(TOKEN_A);
    await server.sendCommandExecuted(1, commandEvent({
      command: null,
      source: 'event',
      event: { key: 'onraid', sourceType: 'eventsub', twitchSource: 'channel.raid', action: '', username: '', message: '' },
    }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(messages()[0]).toMatchObject({ key: null, value: { source: 'event' } });
    expect(messages()[0].value).not.toHaveProperty('endpointResponse');
    expect(logger.info).toHaveBeenCalledWith('Overlay event sent: onraid (event) to 1 overlay(s).');
  });

  it('includes only the safe command user and input context used by overlay templates', async () => {
    await startServer();
    const { messages } = await connect(TOKEN_A);
    await server.sendCommandExecuted(1, commandEvent({
      user: {
        id: '123', username: 'ana', displayName: 'Ana', isBroadcaster: false,
        isMod: true, isVip: false, isSubscriber: true,
      },
      commandValue: 'hola Runge',
    }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(messages()[0]!.value).toMatchObject({
      user: {
        id: '123', username: 'ana', displayName: 'Ana', isMod: true, isSubscriber: true,
      },
      commandValue: 'hola Runge',
    });
  });

  it('truncates large payloads to stay under the size limit, keeping the triggers whole', async () => {
    const triggers: TriggerRef[] = [{ sourceType: 'powerup', eventKey: 'k' }, { sourceType: 'eventsub', eventKey: 'onpowerup' }];
    await startServer({ findEnabledTriggers: async () => stored(triggers) });
    const { messages } = await connect(TOKEN_A);
    const big = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`field${index}`, 'y'.repeat(400)]));
    await server.sendCommandExecuted(1, commandEvent({
      data: big,
      response: 'r'.repeat(1000),
      commandValue: 'v'.repeat(3000),
      endpointResponse: big,
      endpointError: 'e',
      event: { key: 'k', sourceType: 'powerup', twitchSource: 't', action: 'a', username: 'u', message: 'm' },
    }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(messages()[0].value).toEqual({
      source: 'chat',
      data: { truncated: true },
      response: 'r'.repeat(400),
      commandValue: 'v'.repeat(400),
      event: { truncated: true },
      endpointResponse: { truncated: true },
      endpointError: { truncated: true },
      overlayTriggers: ['powerup:k', 'eventsub:onpowerup'],
    });
  });

  it('sends each event to every overlay of its channel and to no other channel', async () => {
    await startServer();
    const first = await connect(TOKEN_A);
    const second = await connect(TOKEN_A);
    const other = await connect(TOKEN_B);
    await server.forChannel(1).commandExecuted(commandEvent());
    await vi.waitFor(() => expect(second.messages()).toHaveLength(1));
    expect(first.messages()).toHaveLength(1);
    await server.forChannel(2).commandExecuted(commandEvent({ command: '!otro' }));
    await vi.waitFor(() => expect(other.messages()).toHaveLength(1));
    expect(other.messages()[0]).toMatchObject({ key: '!otro' });
    expect(first.messages()).toHaveLength(1);
    expect(logger.info).toHaveBeenCalledWith('Overlay event sent: !hola (chat) to 2 overlay(s).');
  });

  it('sends a preview to every overlay of its channel, adds the current overlay token, and excludes other channels', async () => {
    await startServer();
    const first = await connect(TOKEN_A);
    const second = await connect(TOKEN_A);
    const other = await connect(TOKEN_B);

    await server.sendPreview(1, overlayPreview);

    await vi.waitFor(() => expect(second.messages()).toHaveLength(1));
    expect(first.messages()).toEqual([{ ...overlayPreview, token: TOKEN_A }]);
    expect(second.messages()).toEqual([{ ...overlayPreview, token: TOKEN_A }]);
    expect(other.messages()).toEqual([]);
  });

  it('does not send a preview through sockets with an obsolete overlay token', async () => {
    await startServer();
    const stale = await connect(TOKEN_A);
    channelTokens.set(1, 'regenerated-overlay-token');

    await server.sendPreview(1, overlayPreview);

    await expect(stale.closed).resolves.toBe(1008);
    expect(stale.messages()).toEqual([]);
  });

  it('sends nothing to a channel without overlays', async () => {
    await startServer();
    await connect(TOKEN_B);
    await server.sendCommandExecuted(1, commandEvent());
    expect(logger.info).toHaveBeenCalledWith('No overlay connected to the channel. Command event not sent.');
  });

  it('forgets an overlay when it disconnects', async () => {
    await startServer();
    const { client } = await connect(TOKEN_A);
    client.close();
    await vi.waitFor(async () => {
      await server.sendCommandExecuted(1, commandEvent());
      expect(logger.info).toHaveBeenCalledWith('No overlay connected to the channel. Command event not sent.');
    });
  });

  it('closes the overlays of a regenerated token on the next event and keeps sending to the new token', async () => {
    await startServer();
    const old = await connect(TOKEN_A);
    const newToken = 'n'.repeat(43);
    channelTokens.set(1, newToken);
    const current = await connect(newToken);
    await server.sendCommandExecuted(1, commandEvent());
    await expect(old.closed).resolves.toBe(1008);
    await vi.waitFor(() => expect(current.messages()).toHaveLength(1));
    expect(old.messages()).toEqual([]);
    expect(logger.info).toHaveBeenCalledWith('Closing an overlay whose token was regenerated.');
  });

  it('logs a failed send without rejecting or restarting the server', async () => {
    await startServer();
    await connect(TOKEN_A);
    const [serverSocket] = [...servers.list[0].clients];
    vi.spyOn(serverSocket, 'send').mockImplementation(() => { throw new Error('broken pipe'); });
    await expect(server.sendCommandExecuted(1, commandEvent())).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('Could not send the overlay event:', 'broken pipe');
    expect(servers.list).toHaveLength(1);
  });

  it('cannot be attached twice', async () => {
    await startServer();
    expect(() => server.attach(httpServer!)).toThrow('The overlay events server is already attached.');
  });

  it('closes the server and its overlays when stopped, and forgets them', async () => {
    await startServer();
    const { closed } = await connect(TOKEN_A);
    await server.stop();
    await closed;
    await server.sendCommandExecuted(1, commandEvent());
    expect(logger.info).toHaveBeenCalledWith('No overlay connected to the channel. Command event not sent.');
    await expect(server.stop()).resolves.toBeUndefined();
  });

  it('stops taking upgrades from the HTTP server when stopped', async () => {
    await startServer();
    await server.stop();
    expect(httpServer!.listenerCount('upgrade')).toBe(0);
  });
});
