import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestChannel } from '../../helpers/app';
import type { ChannelState } from '@runge-bot/core/domain/accounts';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';

const fakes = vi.hoisted(() => ({
  calls: [] as string[],
  connections: [] as { bot: unknown; joined: string[]; chat: { say: () => Promise<void> } }[],
  runtimes: [] as { channel: { name: string }; chat: unknown }[],
  contexts: [] as unknown[],
  failRuntime: undefined as string | undefined,
  live: new Set<string>(),
  onConnect: async () => undefined as void,
}));

vi.mock('@runge-bot/twitch/chatConnection', () => ({
  ChatConnection: class {
    chat = { say: async () => undefined };

    joined: string[] = [];

    constructor(private readonly bot: { twitchUsername: string }) {
      fakes.connections.push({ bot, joined: this.joined, chat: this.chat });
    }

    join(name: string) { this.joined.push(name); }

    part(name: string) {
      this.joined.splice(this.joined.indexOf(name), 1);
      fakes.calls.push(`part ${name}`);
    }

    get channelCount() { return this.joined.length; }

    async connect() {
      fakes.calls.push(`connect ${this.bot.twitchUsername}`);
      await fakes.onConnect();
    }

    async stop() { fakes.calls.push(`disconnect ${this.bot.twitchUsername}`); }
  },
}));
vi.mock('../../../apps/server/src/runtime/channelRuntime', () => ({
  ChannelRuntime: class {
    handleMessage = () => undefined;

    constructor(public readonly channel: { name: string }, chat: unknown) {
      fakes.runtimes.push({ channel, chat });
    }

    async start() {
      if (fakes.failRuntime === this.channel.name) throw new Error('timers down');
      fakes.calls.push(`start ${this.channel.name}`);
    }

    stop() { fakes.calls.push(`stop ${this.channel.name}`); }

    async say(message: string) { fakes.calls.push(`say ${this.channel.name}: ${message}`); }

    async reloadTimers() { fakes.calls.push(`reload timers ${this.channel.name}`); }
  },
}));
vi.mock('@runge-bot/twitch/streamStatus', () => ({
  initializeStreamStatus: vi.fn(async (channel: { name: string }) => { fakes.calls.push(`stream ${channel.name}`); }),
  fetchStreamsOnline: vi.fn(async (channels: { id: number; name: string }[]) => {
    for (const { name } of channels) fakes.calls.push(`stream ${name}`);
    return new Map(channels.map(({ id, name }) => [id, fakes.live.has(name)]));
  }),
}));
vi.mock('../../../apps/server/src/services/channelContext', () => ({
  IDLE_CHANNEL_TIMERS: { reload: async () => undefined },
  IDLE_CHANNEL_OVERLAY: { commandExecuted: async () => undefined },
  loadReadyChannelContexts: vi.fn(async () => fakes.contexts),
}));

import { BotSupervisor } from '../../../apps/server/src/runtime/botSupervisor';
import { loadReadyChannelContexts } from '../../../apps/server/src/services/channelContext';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The channel_state rows, by channel ID; a channel without one is active now. */
const states = new Map<number, ChannelState>();
const stateOf = (channelId: number): ChannelState => states.get(channelId) ?? { lastActiveAt: Date.now(), pause: null };
const repos = {
  channels: {
    getChannelState: async (channelId: number) => stateOf(channelId),
    recordChannelActivity: async (channelId: number, at: number) => {
      const state = stateOf(channelId);
      states.set(channelId, { ...state, lastActiveAt: Math.max(state.lastActiveAt, at) });
    },
    setChannelPause: async (channelId: number, pause: ChannelState['pause']) => {
      states.set(channelId, { ...stateOf(channelId), pause });
    },
  },
} as unknown as Repositories;
let nextId = 1;
const channelWithBot = (name: string, botId: string, botUsername: string): ChannelContext => createTestChannel({
  id: nextId++,
  name,
  broadcaster: { twitchId: `${name}-id`, twitchUsername: name },
  bot: { twitchId: botId, twitchUsername: botUsername },
  repos,
});

beforeEach(() => {
  fakes.calls.splice(0);
  fakes.connections.splice(0);
  fakes.runtimes.splice(0);
  fakes.contexts = [];
  fakes.failRuntime = undefined;
  fakes.live.clear();
  states.clear();
  fakes.onConnect = async () => undefined;
  vi.mocked(logger.error).mockClear();
});

describe('BotSupervisor', () => {
  it('loads and starts without a ready channel', async () => {
    const supervisor = await BotSupervisor.load(repos);
    expect(supervisor.channelNames).toEqual([]);
    await supervisor.start();
    expect(fakes.calls).toEqual([]);
  });

  it('loads the channels with the overlays, the token store, and the listeners it is given', async () => {
    fakes.contexts = [channelWithBot('uno', '10', 'botty')];
    const overlays = { forChannel: () => ({ commandExecuted: async () => undefined }) };
    const tokens = { load: vi.fn(), get: vi.fn(), onLoginExpired: vi.fn() };
    const onChannelChange = vi.fn();
    const onMusicUsage = vi.fn();
    await BotSupervisor.load(repos, { overlays, tokens, onChannelChange, onMusicUsage });
    expect(loadReadyChannelContexts).toHaveBeenCalledWith(repos, overlays, tokens, onChannelChange, onMusicUsage);
  });

  it('shares one chat connection per bot and gives every channel its own runtime', async () => {
    fakes.contexts = [channelWithBot('uno', '10', 'botty'), channelWithBot('dos', '10', 'botty'), channelWithBot('tres', '20', 'otherbot')];
    const supervisor = await BotSupervisor.load(repos);
    expect(supervisor.channelNames).toEqual(['uno', 'dos', 'tres']);
    await supervisor.start();

    expect(fakes.connections.map(({ bot, joined }) => [(bot as { twitchUsername: string }).twitchUsername, joined])).toEqual([
      ['botty', ['uno', 'dos']],
      ['otherbot', ['tres']],
    ]);
    expect(fakes.runtimes.map(({ channel }) => channel.name)).toEqual(['uno', 'dos', 'tres']);
    expect(fakes.runtimes[1].chat).toBe(fakes.connections[0].chat);
    expect(fakes.runtimes[2].chat).toBe(fakes.connections[1].chat);
    expect(fakes.calls).toEqual([
      'stream uno', 'stream dos', 'stream tres',
      'connect botty', 'connect otherbot',
      'start uno', 'start dos', 'start tres',
    ]);
  });

  it('keeps the other channels running when one fails to start', async () => {
    fakes.contexts = [channelWithBot('uno', '10', 'botty'), channelWithBot('dos', '20', 'otherbot')];
    fakes.failRuntime = 'uno';
    await (await BotSupervisor.load(repos)).start();
    expect(fakes.calls).toContain('start dos');
    expect(logger.error).toHaveBeenCalledWith('Channel uno failed to start:', new Error('timers down'));
  });

  it('tells onChannelFailed which channel did not start', async () => {
    fakes.contexts = [channelWithBot('uno', '10', 'botty'), channelWithBot('dos', '20', 'otherbot')];
    fakes.failRuntime = 'uno';
    const onChannelFailed = vi.fn();
    await (await BotSupervisor.load(repos, { onChannelFailed })).start();
    expect(onChannelFailed).toHaveBeenCalledOnce();
    expect(onChannelFailed).toHaveBeenCalledWith(expect.objectContaining({ name: 'uno' }), expect.any(Error));
  });

  it('stops every runtime and disconnects every bot', async () => {
    fakes.contexts = [channelWithBot('uno', '10', 'botty'), channelWithBot('dos', '20', 'otherbot')];
    const supervisor = await BotSupervisor.load(repos);
    await supervisor.start();
    fakes.calls.splice(0);
    await supervisor.stop();
    expect(fakes.calls).toEqual(['stop uno', 'stop dos', 'disconnect botty', 'disconnect otherbot']);
  });

  it('starts no runtime when it is stopped while the chats connect', async () => {
    fakes.contexts = [channelWithBot('uno', '10', 'botty')];
    const supervisor = await BotSupervisor.load(repos);
    fakes.onConnect = async () => { await supervisor.stop(); };
    await supervisor.start();
    expect(fakes.calls).not.toContain('start uno');
  });
});

describe('BotSupervisor.startChannel', () => {
  const running = async (...channels: ChannelContext[]) => {
    fakes.contexts = channels;
    const supervisor = await BotSupervisor.load(repos);
    await supervisor.start();
    fakes.calls.splice(0);
    return supervisor;
  };

  it('starts a channel that became ready with a bot that was not connected', async () => {
    const supervisor = await running(channelWithBot('uno', '10', 'botty'));
    const nuevo = channelWithBot('nuevo', '20', 'otherbot');
    fakes.contexts = [...fakes.contexts, nuevo];
    await supervisor.startChannel(nuevo.id);
    expect(fakes.calls).toEqual(['stream nuevo', 'connect otherbot', 'start nuevo']);
    expect(supervisor.channelNames).toEqual(['uno', 'nuevo']);
    expect(fakes.connections[1].joined).toEqual(['nuevo']);
  });

  it('joins a channel to the connection its bot already has', async () => {
    const supervisor = await running(channelWithBot('uno', '10', 'botty'));
    const nuevo = channelWithBot('nuevo', '10', 'botty');
    fakes.contexts = [...fakes.contexts, nuevo];
    await supervisor.startChannel(nuevo.id);
    expect(fakes.calls).toEqual(['stream nuevo', 'start nuevo']);
    expect(fakes.connections).toHaveLength(1);
    expect(fakes.connections[0].joined).toEqual(['uno', 'nuevo']);
    expect(fakes.runtimes.at(-1)!.chat).toBe(fakes.connections[0].chat);
  });

  it('restarts a running channel, disconnecting a bot left without channels', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    const supervisor = await running(uno);
    fakes.contexts = [{ ...uno, bot: { twitchId: '20', twitchUsername: 'otherbot' } }];
    await supervisor.startChannel(uno.id);
    expect(fakes.calls).toEqual(['stop uno', 'part uno', 'disconnect botty', 'stream uno', 'connect otherbot', 'start uno']);
    expect(supervisor.channelNames).toEqual(['uno']);

    fakes.calls.splice(0);
    await supervisor.stop();
    expect(fakes.calls).toEqual(['stop uno', 'disconnect otherbot']);
  });

  it('keeps a bot connected while it still has channels', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    const supervisor = await running(uno, channelWithBot('dos', '10', 'botty'));
    await supervisor.startChannel(uno.id);
    expect(fakes.calls).toEqual(['stop uno', 'part uno', 'stream uno', 'start uno']);
  });

  it('warns about a channel that is not ready', async () => {
    const supervisor = await running(channelWithBot('uno', '10', 'botty'));
    await supervisor.startChannel(999);
    expect(fakes.calls).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith('Channel 999 is not ready: it needs a bot and tokens for both accounts.');
  });

  it('waits for the startup in progress, and does nothing once stopped', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    fakes.contexts = [uno];
    const supervisor = await BotSupervisor.load(repos);
    const nuevo = channelWithBot('nuevo', '20', 'otherbot');
    const starting = supervisor.start();
    fakes.contexts = [uno, nuevo];
    await Promise.all([starting, supervisor.startChannel(nuevo.id)]);
    expect(fakes.calls).toEqual(['stream uno', 'connect botty', 'start uno', 'stream nuevo', 'connect otherbot', 'start nuevo']);

    await supervisor.stop();
    fakes.calls.splice(0);
    await supervisor.startChannel(nuevo.id);
    expect(fakes.calls).toEqual([]);
  });
});

describe('BotSupervisor control of running channels', () => {
  it('reloads timers and says messages only in the channels it runs', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    fakes.contexts = [uno];
    const supervisor = await BotSupervisor.load(repos);
    await expect(supervisor.say(uno.id, 'Hola')).resolves.toBe(false);
    await supervisor.start();
    fakes.calls.splice(0);
    await expect(supervisor.say(uno.id, 'Hola')).resolves.toBe(true);
    await expect(supervisor.reloadTimers(uno.id)).resolves.toBe(true);
    await expect(supervisor.reloadTimers(999)).resolves.toBe(false);
    expect(fakes.calls).toEqual(['say uno: Hola', 'reload timers uno']);
  });

  it('reports the status of each channel when it starts or stops', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    uno.stream.isOnline = true;
    fakes.contexts = [uno];
    const onStatusChange = vi.fn();
    const supervisor = await BotSupervisor.load(repos, { onStatusChange });
    expect(supervisor.getChannelStatus(uno.id)).toEqual({ running: false, online: false, paused: null });
    await supervisor.start();
    expect(supervisor.getChannelStatus(uno.id)).toEqual({ running: true, online: true, paused: null });
    expect(onStatusChange).toHaveBeenCalledWith(uno.id, { running: true, online: true, paused: null });

    await supervisor.startChannel(uno.id);
    expect(onStatusChange.mock.calls.map(([, status]) => status.running)).toEqual([true, false, true]);
  });
});

describe('BotSupervisor pauses', () => {
  const load = async (...channels: ChannelContext[]) => {
    fakes.contexts = channels;
    const onStatusChange = vi.fn();
    const supervisor = await BotSupervisor.load(repos, { onStatusChange });
    return { supervisor, onStatusChange };
  };

  it('loads a paused channel without running it', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    states.set(uno.id, { lastActiveAt: 0, pause: { reason: 'manual', at: 1 } });
    const { supervisor } = await load(uno, channelWithBot('dos', '10', 'botty'));
    await supervisor.start();
    expect(fakes.calls).toEqual(['stream dos', 'connect botty', 'start dos']);
    expect(supervisor.getChannelStatus(uno.id)).toEqual({ running: false, online: false, paused: 'manual' });
    await supervisor.stop();
  });

  it('pauses a running channel until it is resumed, also across a new login', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    const { supervisor, onStatusChange } = await load(uno);
    await supervisor.start();
    fakes.calls.splice(0);

    await supervisor.pauseChannel(uno.id);
    expect(fakes.calls).toEqual(['stop uno', 'part uno', 'disconnect botty']);
    expect(states.get(uno.id)?.pause).toEqual({ reason: 'manual', at: expect.any(Number) });
    expect(onStatusChange).toHaveBeenLastCalledWith(uno.id, { running: false, online: false, paused: 'manual' });

    fakes.calls.splice(0);
    await supervisor.startChannel(uno.id);
    expect(fakes.calls).toEqual([]);

    await supervisor.resumeChannel(uno.id);
    expect(fakes.calls).toEqual(['stream uno', 'connect botty', 'start uno']);
    expect(states.get(uno.id)?.pause).toBeNull();
    expect(supervisor.getChannelStatus(uno.id)).toMatchObject({ running: true, paused: null });
    await supervisor.stop();
  });

  it('pauses the channels without activity for the configured days, never one that is live', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    const dos = channelWithBot('dos', '10', 'botty');
    const tres = channelWithBot('tres', '10', 'botty');
    const { supervisor } = await load(uno, dos, tres);
    await supervisor.start();
    const now = Date.now();
    states.set(uno.id, { lastActiveAt: now - 31 * DAY_MS, pause: null });
    states.set(dos.id, { lastActiveAt: now - 31 * DAY_MS, pause: null });
    states.set(tres.id, { lastActiveAt: now - 29 * DAY_MS, pause: null });
    dos.stream.isOnline = true;
    fakes.calls.splice(0);

    await supervisor.checkInactivity(now);
    expect(fakes.calls).toEqual(['stop uno', 'part uno']);
    expect(supervisor.getChannelStatus(uno.id)).toMatchObject({ running: false, paused: 'inactive' });
    expect(supervisor.getChannelStatus(dos.id)).toMatchObject({ running: true, paused: null });
    expect(supervisor.getChannelStatus(tres.id)).toMatchObject({ running: true, paused: null });
    await supervisor.stop();
  });

  it('runs again a channel paused for inactivity when it goes live, but not a manual pause', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    const dos = channelWithBot('dos', '20', 'otherbot');
    states.set(uno.id, { lastActiveAt: 0, pause: { reason: 'inactive', at: 1 } });
    states.set(dos.id, { lastActiveAt: 0, pause: { reason: 'manual', at: 1 } });
    const { supervisor } = await load(uno, dos);
    await supervisor.start();
    fakes.live.add('dos');

    await supervisor.wakeOnStream();
    expect(fakes.calls).toEqual(['stream uno']);

    fakes.live.add('uno');
    fakes.calls.splice(0);
    await supervisor.wakeOnStream();
    expect(fakes.calls).toEqual(['stream uno', 'stream uno', 'connect botty', 'start uno']);
    expect(states.get(uno.id)).toEqual({ lastActiveAt: expect.any(Number), pause: null });
    expect(states.get(uno.id)!.lastActiveAt).toBeGreaterThan(0);
    expect(supervisor.getChannelStatus(dos.id)).toMatchObject({ running: false, paused: 'manual' });
    await supervisor.stop();
  });

  it('ends an inactivity pause when the channel logs in again', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    states.set(uno.id, { lastActiveAt: 0, pause: { reason: 'inactive', at: 1 } });
    const { supervisor } = await load(uno);
    await supervisor.start();
    await supervisor.startChannel(uno.id);
    expect(fakes.calls).toEqual(['stream uno', 'connect botty', 'start uno']);
    expect(states.get(uno.id)?.pause).toBeNull();
    await supervisor.stop();
  });

  it('stops every channel of an account that has to log in again', async () => {
    const uno = channelWithBot('uno', '10', 'botty');
    const dos = channelWithBot('dos', '10', 'botty');
    const tres = channelWithBot('tres', '20', 'otherbot');
    const { supervisor } = await load(uno, dos, tres);
    await supervisor.start();
    fakes.calls.splice(0);

    await supervisor.stopAccountChannels('10');
    expect(fakes.calls).toEqual(['stop uno', 'part uno', 'stop dos', 'part dos', 'disconnect botty']);
    await supervisor.stopAccountChannels('tres-id');
    expect(supervisor.channelNames).toEqual([]);
    await supervisor.stop();
  });
});
