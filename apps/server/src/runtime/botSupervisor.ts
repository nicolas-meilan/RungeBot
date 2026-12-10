import type { ChannelStatus } from '@runge-bot/contracts/channels';
import { ChannelContext, ChannelOverlays } from '@runge-bot/core/domain/channel';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { ChannelChangeListener } from '@runge-bot/core/useCases/index';
import type { AccountTokenStore } from '@runge-bot/twitch/auth';
import { ChatConnection } from '@runge-bot/twitch/chatConnection';
import { initializeStreamStatus } from '@runge-bot/twitch/streamStatus';
import { loadReadyChannelContexts } from '../services/channelContext';
import { ChannelRuntime } from './channelRuntime';
import logger from '@runge-bot/core/utils/logger';

export interface BotSupervisorOptions {
  /** Gives each channel its overlay. */
  overlays?: ChannelOverlays;
  /** The single owner of the accounts' tokens in this process. */
  tokens?: AccountTokenStore;
  /** Called when a channel starts or stops running. */
  onStatusChange?: (channelId: number, status: ChannelStatus) => void;
  /** Called after the chat (built-ins) or the runtime (expired list items) changes a channel's content. */
  onChannelChange?: ChannelChangeListener;
  /** Called when a ready channel fails to start. */
  onChannelFailed?: (channel: ChannelContext) => void;
}

/**
 * Runs every ready channel: one ChatConnection per bot account, joined to all the channels of that
 * bot, and one ChannelRuntime per channel. A channel that fails to start is logged and skipped.
 * Channels that become ready later start with startChannel(), without a restart.
 */
export class BotSupervisor {
  private readonly connections = new Map<string, ChatConnection>();
  private readonly runtimes = new Map<number, ChannelRuntime>();
  private readonly channels = new Map<number, ChannelContext>();
  /** start() and startChannel() run one at a time, in order. */
  private queue: Promise<void> = Promise.resolve();
  private stopped = false;

  private constructor(
    private readonly repos: Repositories,
    private readonly options: BotSupervisorOptions,
    channels: ChannelContext[],
  ) {
    for (const channel of channels) this.channels.set(channel.id, channel);
  }

  /** Loads the ready channels, each with its overlay. There may be none yet. */
  public static async load(repos: Repositories, options: BotSupervisorOptions = {}): Promise<BotSupervisor> {
    const channels = await loadReadyChannelContexts(repos, options.overlays, options.tokens, options.onChannelChange);
    return new BotSupervisor(repos, options, channels);
  }

  public get channelNames(): string[] {
    return [...this.channels.values()].map(({ name }) => name);
  }

  /** Checks each stream, connects each bot to its channels' chats, then starts each channel runtime. */
  public start(): Promise<void> {
    return this.enqueue(async () => {
      const runtimes: ChannelRuntime[] = [];
      for (const channel of this.channels.values()) {
        if (this.stopped) return;
        await initializeStreamStatus(channel);
        const connection = this.connectionFor(channel);
        const runtime = new ChannelRuntime(channel, connection.chat);
        connection.join(channel.name, runtime.handleMessage);
        this.runtimes.set(channel.id, runtime);
        runtimes.push(runtime);
      }

      await Promise.all([...this.connections.values()].map((connection) => connection.connect()));
      // Stopped while the chats were connecting: start nothing more.
      if (this.stopped) return;

      await Promise.all(runtimes.map((runtime) => this.startRuntime(runtime)));
    });
  }

  /**
   * Starts a channel that became ready (a login finished) while the bot runs. A channel that was
   * already running restarts, since its bot or its tokens may have changed.
   */
  public startChannel(channelId: number): Promise<void> {
    return this.enqueue(async () => {
      if (this.stopped) return;
      const channel = (await loadReadyChannelContexts(this.repos, this.options.overlays, this.options.tokens, this.options.onChannelChange))
        .find(({ id }) => id === channelId);
      if (!channel) {
        logger.warn(`Channel ${channelId} is not ready: it needs a bot and tokens for both accounts.`);
        return;
      }

      await this.stopChannel(channelId);
      this.channels.set(channelId, channel);
      await initializeStreamStatus(channel);
      const existing = this.connections.get(channel.bot.twitchId);
      const connection = this.connectionFor(channel);
      const runtime = new ChannelRuntime(channel, connection.chat);
      connection.join(channel.name, runtime.handleMessage);
      this.runtimes.set(channelId, runtime);
      if (!existing) await connection.connect();
      if (this.stopped) return;
      await this.startRuntime(runtime);
    });
  }

  /** Whether the bot runs the channel, and whether its stream is live. */
  public getChannelStatus(channelId: number): ChannelStatus {
    const runtime = this.runtimes.get(channelId);
    return { running: !!runtime, online: runtime?.channel.stream.isOnline ?? false };
  }

  /** Reschedules the stored timers of a running channel. False when it does not run. */
  public async reloadTimers(channelId: number): Promise<boolean> {
    const runtime = this.runtimes.get(channelId);
    if (!runtime) return false;
    await runtime.reloadTimers();
    return true;
  }

  /** The bot says a message in a running channel. False when it does not run. */
  public async say(channelId: number, message: string): Promise<boolean> {
    const runtime = this.runtimes.get(channelId);
    if (!runtime) return false;
    await runtime.say(message);
    return true;
  }

  /** Stops every runtime and disconnects every bot. */
  public async stop(): Promise<void> {
    this.stopped = true;
    for (const runtime of this.runtimes.values()) runtime.stop();
    await Promise.all([...this.connections.values()].map((connection) => connection.stop()));
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async startRuntime(runtime: ChannelRuntime): Promise<void> {
    try {
      await runtime.start();
      logger.info(`Channel ${runtime.channel.name} started.`);
      this.notifyStatus(runtime.channel.id);
    } catch (error) {
      logger.error(`Channel ${runtime.channel.name} failed to start:`, error);
      this.options.onChannelFailed?.(runtime.channel);
    }
  }

  /** Stops a running channel and leaves its chat; a bot left without channels disconnects. */
  private async stopChannel(channelId: number): Promise<void> {
    const runtime = this.runtimes.get(channelId);
    if (!runtime) return;
    this.runtimes.delete(channelId);
    runtime.stop();
    this.notifyStatus(channelId);
    const { bot, name } = runtime.channel;
    const connection = this.connections.get(bot.twitchId);
    if (!connection) return;
    connection.part(name);
    if (!connection.channelCount) {
      this.connections.delete(bot.twitchId);
      await connection.stop();
    }
  }

  private notifyStatus(channelId: number): void {
    this.options.onStatusChange?.(channelId, this.getChannelStatus(channelId));
  }

  private connectionFor(channel: ChannelContext): ChatConnection {
    const existing = this.connections.get(channel.bot.twitchId);
    if (existing) return existing;
    const connection = new ChatConnection(channel.bot, channel.accessTokens);
    this.connections.set(channel.bot.twitchId, connection);
    return connection;
  }
}
