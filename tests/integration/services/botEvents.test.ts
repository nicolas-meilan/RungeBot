import type { AddressInfo } from 'node:net';
import type { WebSocket as WsClient, WebSocketServer as WsServer } from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '../../../src/utils/logger';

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

type BotEvents = typeof import('../../../src/services/botEvents');
let botEvents: BotEvents;
const clients: WsClient[] = [];

const loadModule = async () => {
  vi.resetModules();
  botEvents = await import('../../../src/services/botEvents');
  botEvents.startBotEventsServer();
};

beforeEach(() => {
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
});

afterEach(async () => {
  clients.splice(0).forEach((client) => client.terminate());
  await Promise.all(servers.list.splice(0).map((server) => new Promise((resolve) => {
    server.clients.forEach((client) => client.terminate());
    server.close(resolve);
  })));
  servers.failures = 0;
  vi.useRealTimers();
});

const portOf = async (server: WsServer) => {
  if (!server.address()) await new Promise((resolve) => server.once('listening', resolve));
  return (server.address() as AddressInfo).port;
};

type Connection = { client: WsClient; messages: () => Record<string, unknown>[] };

const connect = async (password?: string): Promise<Connection> => {
  const port = await portOf(servers.list.at(-1)!);
  const received: Record<string, unknown>[] = [];
  const client = new WebSocket(`ws://127.0.0.1:${port}`);
  clients.push(client);
  client.on('message', (data) => received.push(JSON.parse(data.toString())));
  await new Promise((resolve, reject) => { client.once('open', resolve); client.once('error', reject); });
  await vi.waitFor(() => expect(received).toEqual([{ type: 'PASSWORD' }]));
  if (password !== undefined) {
    client.send(password);
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Correct password. Storing WebSocket connection.'));
  }
  return { client, messages: () => received.slice(1) };
};

const commandEvent = (overrides: Partial<Parameters<BotEvents['sendEventCommandExecuted']>[0]> = {}) => ({
  command: '!hola',
  source: 'chat' as const,
  data: { user: 'ana' },
  response: 'Hola ana',
  ...overrides,
});

describe('bot events server', () => {
  it('starts nothing on import', async () => {
    vi.resetModules();
    await import('../../../src/services/botEvents');
    expect(servers.list).toEqual([]);
  });

  it('starts when asked and asks every new connection for the password', async () => {
    await loadModule();
    expect(servers.list).toHaveLength(1);
    expect(logger.info).toHaveBeenCalledWith('WebSocket server started on port ');
    await connect();
    expect(logger.info).toHaveBeenCalledWith('New connection established.');
  });

  it('rejects wrong passwords and closes the connection', async () => {
    await loadModule();
    const { client, messages } = await connect();
    const closed = new Promise((resolve) => client.once('close', resolve));
    client.send('wrong');
    await closed;
    expect(messages()).toEqual([{ type: 'WRONG_PASSWORD' }]);
    expect(logger.error).toHaveBeenCalledWith('Incorrect password. Disconnecting.');
  });

  it('does not send events until a connection gives the right password', async () => {
    await loadModule();
    await connect();
    await botEvents.sendEventCommandExecuted(commandEvent());
    expect(logger.info).toHaveBeenCalledWith('No active WebSocket connection. Command event not sent.');
  });

  it('sends sanitized command events to the authenticated overlay', async () => {
    await loadModule();
    const { messages } = await connect('overlay-secret');
    await botEvents.sendEventCommandExecuted(commandEvent({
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
    expect(logger.info).toHaveBeenCalledWith('Overlay event sent: !hola (chat).');
  });

  it('sends events without a command, named by their event key', async () => {
    await loadModule();
    const { messages } = await connect('overlay-secret');
    await botEvents.sendEventCommandExecuted(commandEvent({
      command: null,
      source: 'event',
      event: { key: 'onraid', sourceType: 'eventsub', twitchSource: 'channel.raid', action: '', username: '', message: '' },
    }));
    await vi.waitFor(() => expect(messages()).toHaveLength(1));
    expect(messages()[0]).toMatchObject({ key: null, value: { source: 'event' } });
    expect(messages()[0].value).not.toHaveProperty('endpointResponse');
    expect(logger.info).toHaveBeenCalledWith('Overlay event sent: onraid (event).');
  });

  it('truncates large payloads to stay under the size limit', async () => {
    await loadModule();
    const { messages } = await connect('overlay-secret');
    const big = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`field${index}`, 'y'.repeat(400)]));
    await botEvents.sendEventCommandExecuted(commandEvent({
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

  it('forgets the overlay when it disconnects', async () => {
    await loadModule();
    const { client } = await connect('overlay-secret');
    client.close();
    await vi.waitFor(() => expect(servers.list[0].clients.size).toBe(0));
    expect(logger.info).toHaveBeenCalledWith('Connection closed.');
    await botEvents.sendEventCommandExecuted(commandEvent());
    expect(logger.info).toHaveBeenCalledWith('No active WebSocket connection. Command event not sent.');
  });

  it('restarts the server when sending fails', async () => {
    await loadModule();
    await connect('overlay-secret');
    const [serverSocket] = [...servers.list[0].clients];
    vi.spyOn(serverSocket, 'send').mockImplementation(() => { throw new Error('broken pipe'); });
    await botEvents.sendEventCommandExecuted(commandEvent());
    expect(logger.error).toHaveBeenCalledWith('WebSocket Error');
    expect(servers.list).toHaveLength(2);
  });

  it('retries to start the server five times, five seconds apart', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    servers.failures = 6;
    await loadModule();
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
    await loadModule();
    expect(logger.error).toHaveBeenCalledWith('WebSocket server error:');
    await vi.advanceTimersByTimeAsync(5000);
    expect(servers.list).toHaveLength(1);
  });

  it('closes the server and its connections when stopped, and forgets the overlay', async () => {
    await loadModule();
    const { client } = await connect('overlay-secret');
    const closed = new Promise((resolve) => client.once('close', resolve));
    await botEvents.stopBotEventsServer();
    await closed;
    await botEvents.sendEventCommandExecuted(commandEvent());
    expect(logger.info).toHaveBeenCalledWith('No active WebSocket connection. Command event not sent.');
    await expect(botEvents.stopBotEventsServer()).resolves.toBeUndefined();
  });

  it('cancels a pending restart when stopped', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    servers.failures = 1;
    await loadModule();
    await botEvents.stopBotEventsServer();
    await vi.advanceTimersByTimeAsync(5000);
    expect(servers.list).toHaveLength(0);
  });
});

