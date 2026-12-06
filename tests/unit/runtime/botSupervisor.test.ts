import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestChannel } from '../../helpers/app';
import type { ChannelContext } from '@twitch-bot/core/domain/channel';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import logger from '@twitch-bot/core/utils/logger';

const fakes = vi.hoisted(() => ({
  calls: [] as string[],
  connections: [] as { bot: unknown; joined: string[]; chat: { say: () => Promise<void> } }[],
  runtimes: [] as { channel: { name: string }; chat: unknown }[],
  contexts: [] as unknown[],
  failRuntime: undefined as string | undefined,
  onConnect: async () => undefined as void,
}));

vi.mock('@twitch-bot/twitch/chatConnection', () => ({
  ChatConnection: class {
    chat = { say: async () => undefined };

    joined: string[] = [];

    constructor(private readonly bot: { twitchUsername: string }) {
      fakes.connections.push({ bot, joined: this.joined, chat: this.chat });
    }

    join(name: string) { this.joined.push(name); }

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
  },
}));
vi.mock('@twitch-bot/twitch/streamStatus', () => ({
  initializeStreamStatus: vi.fn(async (channel: { name: string }) => { fakes.calls.push(`stream ${channel.name}`); }),
}));
vi.mock('../../../apps/server/src/services/channelContext', () => ({
  IDLE_CHANNEL_TIMERS: { reload: async () => undefined },
  IDLE_CHANNEL_OVERLAY: { commandExecuted: async () => undefined },
  loadReadyChannelContexts: vi.fn(async () => fakes.contexts),
}));

import { BotSupervisor } from '../../../apps/server/src/runtime/botSupervisor';
import { loadReadyChannelContexts } from '../../../apps/server/src/services/channelContext';

const repos = {} as Repositories;
const channelWithBot = (name: string, botId: string, botUsername: string): ChannelContext => createTestChannel({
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
  fakes.onConnect = async () => undefined;
  vi.mocked(logger.error).mockClear();
});

describe('BotSupervisor', () => {
  it('refuses to load without a ready channel', async () => {
    await expect(BotSupervisor.load(repos)).rejects.toThrow('No channel is ready: add one with yarn channel:add <broadcaster> <bot>.');
  });

  it('loads the channels with the overlays it is given', async () => {
    fakes.contexts = [channelWithBot('uno', '10', 'botty')];
    const overlays = { forChannel: () => ({ commandExecuted: async () => undefined }) };
    await BotSupervisor.load(repos, overlays);
    expect(loadReadyChannelContexts).toHaveBeenCalledWith(repos, overlays);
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
