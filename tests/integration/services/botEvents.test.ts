import type { AddressInfo } from 'node:net';
import type { WebSocket as WsClient, WebSocketServer as WsServer } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@twitch-bot/core/utils/logger';

const servers = vi.hoisted(() => ({ list: [] as WsServer[], failures: 0 }));

vi.mock('ws', async (importOriginal) => {
  const original = await importOriginal<typeof import('ws')>();
  class TrackedWebSocketServer extends original.WebSocketServer {
    constructor(...args: ConstructorParameters<typeof original.WebSocketServer>) {
      if (servers.failures > 0) {
        servers.failures -= 1;
        throw new Error('port in use');
      }
      super(...args);
      servers.list.push(this);
    }
  }
  return { ...original, default: original.WebSocket, WebSocket: original.WebSocket, WebSocketServer: TrackedWebSocketServer };
});

const { WebSocket } = await vi.importActual<typeof import('ws')>('ws');

type BotEventsModule = typeof import('../../../apps/bot/src/services/botEvents');
type CommandEvent = import('@twitch-bot/core/domain/channel').CommandExecutedEvent;
let server: InstanceType<BotEventsModule['BotEventsServer']>;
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

const startServer = async () => {
  vi.resetModules();
  const { BotEventsServer } = await import('../../../apps/bot/src/services/botEvents');
  server = new BotEventsServer(channels);
  server.start();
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
  await Promise.all(servers.list.splice(0).map((wss) => new Promise((resolve) => {
    wss.clients.forEach((client) => client.terminate());
    wss.close(resolve);
  })));
  servers.failures = 0;
  vi.useRealTimers();
});

const portOf = async (wss: WsServer) => {
  if (!wss.address()) await new Promise((resolve) => wss.once('listening', resolve));
  return (wss.address() as AddressInfo).port;
};

type Connection = { client: WsClient; messages: () => Record<string, unknown>[]; closed: Promise<number> };

const open = async (path: string): Promise<Connection> => {
  const port = await portOf(servers.list.at(-1)!);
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
  ...overrides,
});

describe('bot events server', () => {
  it('starts nothing until asked', async () => {
    vi.resetModules();
    const { BotEventsServer } = await import('../../../apps/bot/src/services/botEvents');
    new BotEventsServer(channels);
    expect(servers.list).toEqual([]);
  });

  it('accepts overlays at the path of a known overlay token', async () => {
    await startServer();
    expect(servers.list).toHaveLength(1);
    expect(logger.info).toHaveBeenCalledWith('WebSocket server started on port ');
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

  it('truncates large payloads to stay under the size limit', async () => {
    await startServer();
    const { messages } = await connect(TOKEN_A);
    const big = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`field${index}`, 'y'.repeat(400)]));
    await server.sendCommandExecuted(1, commandEvent({
      data: big,
      response: 'r'.repeat(1000),
      endpointResponse: big,
      endpointError: 'e',
      event: { key: 'k', sourceType: 'powerup', twitchSource: 't', action: 'a', username: 'u', message: 'm' },
    }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(messages()[0].value).toEqual({
      source: 'chat',
      data: { truncated: true },
      response: 'r'.repeat(400),
      event: { truncated: true },
      endpointResponse: { truncated: true },
      endpointError: { truncated: true },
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

  it('retries to start the server five times, five seconds apart', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    servers.failures = 6;
    await startServer();
    expect(servers.list).toHaveLength(0);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(logger.info).toHaveBeenCalledWith(`Retrying to start WebSocket server... Attempt ${attempt}/5`);
      await vi.advanceTimersByTimeAsync(5000);
    }
    expect(logger.error).toHaveBeenCalledWith('Max retries reached. WebSocket server failed to start.');
    expect(servers.list).toHaveLength(0);
  });

  it('starts after a failed attempt', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    servers.failures = 1;
    await startServer();
    expect(logger.error).toHaveBeenCalledWith('WebSocket server error:');
    await vi.advanceTimersByTimeAsync(5000);
    expect(servers.list).toHaveLength(1);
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

  it('cancels a pending restart when stopped', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    servers.failures = 1;
    await startServer();
    await server.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(servers.list).toHaveLength(0);
  });
});
