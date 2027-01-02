import type { ChannelStatus } from '@runge-bot/contracts/channels';
import { getAppConfig } from '@runge-bot/config/appConfig';
import type { ChannelPauseReason } from '@runge-bot/core/domain/accounts';
import { ChannelContext, ChannelOverlays } from '@runge-bot/core/domain/channel';
import type { MusicUsageListener } from '@runge-bot/core/domain/music';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { isChannelInactive } from '@runge-bot/core/useCases/channels';
import { createServices, type ChannelChangeListener, type Services } from '@runge-bot/core/useCases/index';
import type { AccountTokenStore } from '@runge-bot/twitch/auth';
import { ChatConnection } from '@runge-bot/twitch/chatConnection';
import { fetchStreamsOnline, initializeStreamStatus } from '@runge-bot/twitch/streamStatus';
import { loadReadyChannelContexts } from '../services/channelContext';
import { ChannelRuntime } from './channelRuntime';
import logger from '@runge-bot/core/utils/logger';

/** How often the running channels are checked for inactivity. */
export const INACTIVITY_CHECK_MS = 60 * 60 * 1000;
/** How often the channels paused for inactivity are asked whether they went live. */
export const STREAM_WAKE_CHECK_MS = 5 * 60 * 1000;

export interface BotSupervisorOptions {
  /** Gives each channel its overlay. */
  overlays?: ChannelOverlays;
  /** The single owner of the accounts' tokens in this process. */
  tokens?: AccountTokenStore;
  /** Called when a channel starts, stops, pauses, or resumes. */
  onStatusChange?: (channelId: number, status: ChannelStatus) => void;
  /** Called after the chat (built-ins) or the runtime (expired list items) changes a channel's content. */
  onChannelChange?: ChannelChangeListener;
  /** Hears what the chat's song requests count for the anonymous statistics. */
  onMusicUsage?: MusicUsageListener;
  /** Called when a ready channel fails to start. */
  onChannelFailed?: (channel: ChannelContext, error: unknown) => void;
}

/**
 * Runs every ready channel: one ChatConnection per bot account, joined to all the channels of that
 * bot, and one ChannelRuntime per channel. A channel that fails to start is logged and skipped.
 * Channels that become ready later start with startChannel(), without a restart.
 *
 * A paused channel stays loaded without running. Every hour, a running channel that is not live and had
 * no stream or panel use for CHANNEL_INACTIVITY_DAYS pauses ('inactive'); every 5 minutes, each channel
 * paused that way is asked whether it went live, and runs again if so. A manual pause only ends with
 * resumeChannel().
 */
export class BotSupervisor {
  private readonly connections = new Map<string, ChatConnection>();
  private readonly runtimes = new Map<number, ChannelRuntime>();
  private readonly channels = new Map<number, ChannelContext>();
  /** The loaded channels the bot does not run, and why. */
  private readonly paused = new Map<number, ChannelPauseReason>();
  private readonly services: Services;
  private readonly intervals: ReturnType<typeof setInterval>[] = [];
  /** start() and the channel changes run one at a time, in order. */
  private queue: Promise<void> = Promise.resolve();
  private stopped = false;

  private constructor(
    private readonly repos: Repositories,
    private readonly options: BotSupervisorOptions,
    channels: ChannelContext[],
  ) {
    for (const channel of channels) this.channels.set(channel.id, channel);
    this.services = createServices(repos);
  }

  /** Loads the ready channels, each with its overlay. There may be none yet. */
  public static async load(repos: Repositories, options: BotSupervisorOptions = {}): Promise<BotSupervisor> {
    const channels = await loadReadyChannelContexts(repos, options.overlays, options.tokens, options.onChannelChange, options.onMusicUsage);
    return new BotSupervisor(repos, options, channels);
  }

  public get channelNames(): string[] {
    return [...this.channels.values()].map(({ name }) => name);
  }

  /**
   * Checks each stream, connects each bot to its channels' chats, then starts each channel runtime.
   * Paused channels stay loaded without running. Then the inactivity and stream checks begin.
   */
  public start(): Promise<void> {
    return this.enqueue(async () => {
      const runtimes: ChannelRuntime[] = [];
      const active: ChannelContext[] = [];
      for (const channel of this.channels.values()) {
        if (this.stopped) return;
        const state = await this.services.channels.getState(channel.id);
        if (state.pause) {
          this.paused.set(channel.id, state.pause.reason);
          logger.info(`Channel ${channel.name} is paused (${state.pause.reason}).`);
          continue;
        }
        active.push(channel);
      }

      await fetchStreamsOnline(active);
      for (const channel of active) {
        if (this.stopped) return;
        if (channel.stream.isOnline) await this.services.channels.recordActivity(channel.id);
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
      this.startChecks();
    });
  }

  /**
   * Starts a channel that became ready (a login finished) while the bot runs. A channel that was
   * already running restarts, since its bot or its tokens may have changed. A login is panel use: it
   * ends an inactivity pause, but a manual pause stays.
   */
  public startChannel(channelId: number): Promise<void> {
    return this.enqueue(() => this.startChannelNow(channelId));
  }

  /** Pauses a channel ('manual': from the panel) and stops it if it runs. It stays paused across restarts. */
  public pauseChannel(channelId: number, reason: ChannelPauseReason = 'manual'): Promise<void> {
    return this.enqueue(async () => {
      const state = await this.services.channels.pause(channelId, reason);
      if (!state.pause) return;
      this.paused.set(channelId, state.pause.reason);
      logger.info(`Channel ${this.channels.get(channelId)?.name ?? channelId} paused (${state.pause.reason}).`);
      await this.stopChannel(channelId);
      this.notifyStatus(channelId);
    });
  }

  /** Ends a channel's pause and starts it if it is ready. */
  public resumeChannel(channelId: number): Promise<void> {
    return this.enqueue(async () => {
      await this.services.channels.resume(channelId);
      this.paused.delete(channelId);
      logger.info(`Channel ${this.channels.get(channelId)?.name ?? channelId} resumed.`);
      await this.startChannelNow(channelId);
      this.notifyStatus(channelId);
    });
  }

  /** Stops every channel where the account is the broadcaster or the bot: its tokens are gone. */
  public stopAccountChannels(twitchId: string): Promise<void> {
    return this.enqueue(async () => {
      for (const channel of [...this.channels.values()]) {
        const role = channel.bot.twitchId === twitchId ? 'bot' : channel.broadcaster.twitchId === twitchId ? 'broadcaster' : undefined;
        if (!role) continue;
        this.channels.delete(channel.id);
        this.paused.delete(channel.id);
        await this.stopChannel(channel.id);
        logger.info(`Channel ${channel.name} stopped: its ${role} has to log in again.`);
      }
    });
  }

  /** Whether the bot runs the channel, whether its stream is live, and why it is paused. */
  public getChannelStatus(channelId: number): ChannelStatus {
    const runtime = this.runtimes.get(channelId);
    return { running: !!runtime, online: runtime?.channel.stream.isOnline ?? false, paused: this.paused.get(channelId) ?? null };
  }

  /** The channels the bot runs whose stream is live. */
  public liveChannelIds(): number[] {
    return [...this.runtimes.values()].filter(({ channel }) => channel.stream.isOnline).map(({ channel }) => channel.id);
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

  /** Pauses the running channels that are not live and had no activity for CHANNEL_INACTIVITY_DAYS. */
  public async checkInactivity(now = Date.now()): Promise<void> {
    const { inactivityDays } = getAppConfig().channels;
    if (!inactivityDays) return;
    for (const runtime of [...this.runtimes.values()]) {
      const { channel } = runtime;
      if (this.stopped) return;
      if (channel.stream.isOnline) continue;
      const state = await this.services.channels.getState(channel.id);
      if (!isChannelInactive(state, now, inactivityDays)) continue;
      logger.info(`Channel ${channel.name} had no stream or panel use for ${inactivityDays} days.`);
      await this.pauseChannel(channel.id, 'inactive');
    }
  }

  /** Runs again each channel paused for inactivity that went live. */
  public async wakeOnStream(): Promise<void> {
    const inactive = [...this.paused]
      .flatMap(([channelId, reason]) => (reason === 'inactive' ? this.channels.get(channelId) ?? [] : []));
    const online = await fetchStreamsOnline(inactive);
    for (const channel of inactive) {
      const channelId = channel.id;
      if (this.stopped) return;
      // Paused by hand, or gone, while Twitch answered.
      if (!online.get(channelId) || this.paused.get(channelId) !== 'inactive') continue;
      logger.info(`Channel ${channel.name} went live: the bot runs it again.`);
      await this.resumeChannel(channelId);
    }
  }

  /** Stops every runtime and disconnects every bot. */
  public async stop(): Promise<void> {
    this.stopped = true;
    for (const interval of this.intervals.splice(0)) clearInterval(interval);
    for (const runtime of this.runtimes.values()) runtime.stop();
    await Promise.all([...this.connections.values()].map((connection) => connection.stop()));
  }

  private async startChannelNow(channelId: number): Promise<void> {
    if (this.stopped) return;
    const channel = (await loadReadyChannelContexts(this.repos, this.options.overlays, this.options.tokens, this.options.onChannelChange))
      .find(({ id }) => id === channelId);
    if (!channel) {
      logger.warn(`Channel ${channelId} is not ready: it needs a bot and tokens for both accounts.`);
      return;
    }

    const state = await this.services.channels.getState(channelId);
    if (state.pause?.reason === 'manual') {
      this.channels.set(channelId, channel);
      this.paused.set(channelId, 'manual');
      await this.stopChannel(channelId);
      logger.info(`Channel ${channel.name} is paused: resume it from the panel.`);
      return;
    }
    if (state.pause) await this.services.channels.resume(channelId);
    this.paused.delete(channelId);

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
  }

  private startChecks(): void {
    if (this.stopped || this.intervals.length) return;
    const run = (check: () => Promise<void>, name: string) => () => {
      check().catch((error: unknown) => logger.error(`The ${name} check failed:`, error));
    };
    run(() => this.checkInactivity(), 'inactivity')();
    this.intervals.push(
      setInterval(run(() => this.checkInactivity(), 'inactivity'), INACTIVITY_CHECK_MS),
      setInterval(run(() => this.wakeOnStream(), 'stream'), STREAM_WAKE_CHECK_MS),
    );
    for (const interval of this.intervals) interval.unref();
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
      this.options.onChannelFailed?.(runtime.channel, error);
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
