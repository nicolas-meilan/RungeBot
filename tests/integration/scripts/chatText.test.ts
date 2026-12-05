import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, execute } from '../../helpers/app';
import { getTestDatabase } from '../../setup/testDatabase';

const tmi = vi.hoisted(() => ({
  clients: [] as { options: unknown; calls: string[] }[],
  failConnect: false,
  failSay: false,
}));
vi.mock('tmi.js', () => {
  class Client {
    calls: string[] = [];

    constructor(public options: unknown) {
      tmi.clients.push(this);
    }

    async connect() {
      if (tmi.failConnect) throw new Error('cannot connect');
      this.calls.push('connect');
    }

    async say(channel: string, message: string) {
      if (tmi.failSay) throw new Error('cannot say');
      this.calls.push(`say ${channel} ${message}`);
    }

    async disconnect() {
      this.calls.push('disconnect');
    }
  }
  return { default: { Client } };
});

const auth = vi.hoisted(() => ({ getAccountTokens: vi.fn() }));
vi.mock('../../../src/services/twitch/auth', () => auth);

const originalArgv = process.argv;
let closed: boolean;

beforeEach(async () => {
  await bootApp();
  tmi.clients.splice(0);
  tmi.failConnect = false;
  tmi.failSay = false;
  auth.getAccountTokens.mockReset().mockResolvedValue({ access_token: 'bot-token', refresh_token: 'r' });
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const db = getTestDatabase();
  closed = false;
  vi.spyOn(db, 'close').mockImplementation(async () => {
    closed = true;
  });
});

afterEach(() => {
  process.argv = originalArgv;
  process.exitCode = undefined;
});

const run = async (...args: string[]) => {
  process.argv = ['node', 'chatText.ts', ...args];
  vi.resetModules();
  await import('../../../src/scripts/chatText');
  await vi.waitFor(() => expect(closed || process.exitCode === 1).toBe(true));
  await new Promise((resolve) => setImmediate(resolve));
};

const failure = () => (vi.mocked(console.error).mock.calls[0]?.[1] as Error | undefined)?.message;

describe('chat-text script', () => {
  it('sends the message to the channel as the bot and disconnects', async () => {
    await run('@Streamer', 'hola', 'chat!');
    expect(tmi.clients).toHaveLength(1);
    expect(tmi.clients[0].options).toEqual({
      identity: { username: 'botty', password: 'oauth:bot-token' },
      channels: ['streamer'],
    });
    expect(tmi.clients[0].calls).toEqual(['connect', 'say streamer hola chat!', 'disconnect']);
    expect(auth.getAccountTokens).toHaveBeenCalledWith(expect.objectContaining({ tokens: expect.any(Object) }), expect.objectContaining({ twitchId: '2002', twitchUsername: 'botty' }));
    expect(console.info).toHaveBeenCalledWith('Message sent to #streamer.');
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    [[], 'Usage: yarn run chat-text <twitch-username> "message". Usernames may include an optional leading @.'],
    [['streamer', '   '], 'Provide the message to send, for example: yarn run chat-text rungekutta93 "hello".'],
  ])('validates the arguments %j', async (args, message) => {
    await run(...args);
    expect(failure()).toBe(message);
    expect(process.exitCode).toBe(1);
    expect(tmi.clients).toHaveLength(0);
    expect(closed).toBe(false);
  });

  it('requires a bot assigned to the channel', async () => {
    await execute('UPDATE chat_channel_settings SET bot_id = NULL');
    await run('streamer', 'hola');
    expect(failure()).toBe('Bot credentials are unavailable. Authorize the bot before using chat-text.');
  });

  it('requires authorized bot credentials', async () => {
    auth.getAccountTokens.mockResolvedValue(undefined);
    await run('streamer', 'hola');
    expect(failure()).toBe('Bot credentials are unavailable. Authorize the bot before using chat-text.');
  });

  it('does not disconnect when it never connected', async () => {
    tmi.failConnect = true;
    await run('streamer', 'hola');
    expect(failure()).toBe('cannot connect');
    expect(tmi.clients[0].calls).toEqual([]);
  });

  it('disconnects even when the message cannot be sent', async () => {
    tmi.failSay = true;
    await run('streamer', 'hola');
    expect(failure()).toBe('cannot say');
    expect(tmi.clients[0].calls).toEqual(['connect', 'disconnect']);
    expect(process.exitCode).toBe(1);
  });
});
