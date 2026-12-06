import { ChannelContext, ChannelOverlays } from '@twitch-bot/core/domain/channel';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import { ChatConnection } from '@twitch-bot/twitch/chatConnection';
import { initializeStreamStatus } from '@twitch-bot/twitch/streamStatus';
import { loadReadyChannelContexts } from '../services/channelContext';
import { ChannelRuntime } from './channelRuntime';
import logger from '@twitch-bot/core/utils/logger';

/**
 * Runs every ready channel: one ChatConnection per bot account, joined to all the channels of that
 * bot, and one ChannelRuntime per channel. A channel that fails to start is logged and skipped.
 */
export class BotSupervisor {
  private readonly connections = new Map<string, ChatConnection>();
  private readonly runtimes: ChannelRuntime[] = [];
  private stopped = false;

  private constructor(private readonly channels: ChannelContext[]) {}

  /**
   * Loads the ready channels, each with its overlay. Rejects when there is none, since the bot would
   * have nothing to run.
   */
  public static async load(repos: Repositories, overlays?: ChannelOverlays): Promise<BotSupervisor> {
    const channels = await loadReadyChannelContexts(repos, overlays);
    if (!channels.length) {
      throw new Error('No channel is ready: add one with yarn channel:add <broadcaster> <bot>.');
    }
    return new BotSupervisor(channels);
  }

  public get channelNames(): string[] {
    return this.channels.map(({ name }) => name);
  }

  /** Checks each stream, connects each bot to its channels' chats, then starts each channel runtime. */
  public async start(): Promise<void> {
    for (const channel of this.channels) {
      if (this.stopped) return;
      await initializeStreamStatus(channel);
      const connection = this.connectionFor(channel);
      const runtime = new ChannelRuntime(channel, connection.chat);
      connection.join(channel.name, runtime.handleMessage);
      this.runtimes.push(runtime);
    }

    await Promise.all([...this.connections.values()].map((connection) => connection.connect()));
    // Stopped while the chats were connecting: start nothing more.
    if (this.stopped) return;

    await Promise.all(this.runtimes.map(async (runtime) => {
      try {
        await runtime.start();
        logger.info(`Channel ${runtime.channel.name} started.`);
      } catch (error) {
        logger.error(`Channel ${runtime.channel.name} failed to start:`, error);
      }
    }));
  }

  /** Stops every runtime and disconnects every bot. */
  public async stop(): Promise<void> {
    this.stopped = true;
    for (const runtime of this.runtimes) runtime.stop();
    await Promise.all([...this.connections.values()].map((connection) => connection.stop()));
  }

  private connectionFor(channel: ChannelContext): ChatConnection {
    const existing = this.connections.get(channel.bot.twitchId);
    if (existing) return existing;
    const connection = new ChatConnection(channel.bot, channel.repos);
    this.connections.set(channel.bot.twitchId, connection);
    return connection;
  }
}
