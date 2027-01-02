import { BeforeApplicationShutdown, Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import type { ChannelStatus } from '@runge-bot/contracts/channels';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Telemetry } from '@runge-bot/core/domain/telemetry';
import logger from '@runge-bot/core/utils/logger';
import type { AccountTokenStore } from '@runge-bot/twitch/auth';
import { BotSupervisor } from '../../runtime/botSupervisor';
import { createSummarySharer } from '../../services/discordSummary';
import { BotEventsServer } from '../../services/botEvents';
import { EventBus } from '../../services/eventBus';
import { ChatAnnouncer } from '../../services/chatAnnouncer';
import { GiveawayStage } from '../../services/giveawayStage';
import { MusicPlayers } from '../../services/musicPlayers';
import type { ServerNotices } from '../../services/serverNotices';
import type { UsageStats } from '../../services/usageStats';
import { ACCOUNT_TOKENS, REPOSITORIES, SERVER_NOTICES, TELEMETRY, USAGE_STATS } from '../tokens';
import type { BotControl } from './botControl';

/**
 * Owns the BotSupervisor: loads the ready channels when the app starts (there may be none), starts
 * the ones that become ready later, and stops them on shutdown. Publishes each channel's status and
 * what the chat changes in it.
 */
@Injectable()
export class BotService implements BotControl, OnApplicationBootstrap, BeforeApplicationShutdown {
  private supervisor: BotSupervisor | undefined;
  private stopListening: (() => void) | undefined;
  private readonly liveChannels = new Set<number>();
  private stopWatchingLive: (() => void) | undefined;
  private summaries: ReturnType<typeof createSummarySharer> | undefined;

  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(BotEventsServer) private readonly botEvents: BotEventsServer,
    @Inject(ACCOUNT_TOKENS) private readonly tokens: AccountTokenStore,
    @Inject(EventBus) private readonly events: EventBus,
    @Inject(SERVER_NOTICES) private readonly notices: ServerNotices,
    @Inject(TELEMETRY) private readonly telemetry: Telemetry,
    @Inject(USAGE_STATS) private readonly usage: UsageStats,
    @Inject(MusicPlayers) private readonly musicPlayers: MusicPlayers,
    @Inject(ChatAnnouncer) private readonly chatAnnouncer: ChatAnnouncer,
    @Inject(GiveawayStage) private readonly giveaways: GiveawayStage,
  ) {}

  /** Logins of the channels the bot runs. */
  get channelNames(): string[] {
    return this.supervisor?.channelNames ?? [];
  }

  /** The channels connect in the background. */
  async onApplicationBootstrap(): Promise<void> {
    const supervisor = await BotSupervisor.load(this.repos, {
      overlays: this.botEvents,
      tokens: this.tokens,
      onStatusChange: (channelId, status) => {
        // A stream starts with its music. Who listens in RungeBot once it is live chose it: other changes of the status leave it.
        if (status.online && !this.liveChannels.has(channelId)) this.musicPlayers.stopListening(channelId);
        if (status.online) this.liveChannels.add(channelId);
        else this.liveChannels.delete(channelId);
        this.events.publish({ type: 'channel.status', channelId, status });
      },
      onMusicUsage: this.usage.count,
      onChannelChange: (channelId, resource) => {
        // The stage tells the panels, not at each person who joins.
        if (resource === 'giveaways') {
          this.giveaways.sync(channelId);
          return;
        }
        if (resource === 'music') void this.musicPlayers.sync(channelId);
        this.events.publish({ type: 'channel.changed', channelId, resource });
      },
      onChannelFailed: (channel, error) => {
        this.telemetry.captureError(error, { source: 'channel_failed' });
        this.notices({ kind: 'channel-failed', channel: channel.name });
      },
    });
    this.supervisor = supervisor;
    this.summaries = createSummarySharer({ repos: this.repos, tokens: this.tokens });
    this.summaries.start();
    this.chatAnnouncer.useVoice((channelId, message) => supervisor.say(channelId, message));
    this.stopWatchingLive = this.usage.watchLiveChannels(() => supervisor.liveChannelIds());
    // Twitch rejected an account's tokens (they were deleted): its channels stop until it logs in again.
    this.stopListening = this.tokens.onLoginExpired((account) => {
      supervisor.stopAccountChannels(account.twitchId).catch((error: unknown) => logger.error('Could not stop the channels of an expired login:', error));
    });
    supervisor.start().catch((error: unknown) => {
      logger.error('Bot startup failed:', error);
      process.exitCode = 1;
    });
  }

  async startChannel(channelId: number): Promise<void> {
    await this.supervisor?.startChannel(channelId);
  }

  async reloadTimers(channelId: number): Promise<boolean> {
    return (await this.supervisor?.reloadTimers(channelId)) ?? false;
  }

  async say(channelId: number, message: string): Promise<boolean> {
    return (await this.supervisor?.say(channelId, message)) ?? false;
  }

  getChannelStatus(channelId: number): ChannelStatus {
    return this.supervisor?.getChannelStatus(channelId) ?? { running: false, online: false, paused: null };
  }

  async pauseChannel(channelId: number): Promise<void> {
    await this.supervisor?.pauseChannel(channelId, 'manual');
  }

  async resumeChannel(channelId: number): Promise<void> {
    await this.supervisor?.resumeChannel(channelId);
  }

  async stopAccountChannels(twitchId: string): Promise<void> {
    await this.supervisor?.stopAccountChannels(twitchId);
  }

  async beforeApplicationShutdown(): Promise<void> {
    const supervisor = this.supervisor;
    this.supervisor = undefined;
    this.chatAnnouncer.useVoice(undefined);
    this.stopListening?.();
    this.stopListening = undefined;
    this.stopWatchingLive?.();
    this.stopWatchingLive = undefined;
    await this.summaries?.stop();
    this.summaries = undefined;
    await supervisor?.stop();
  }
}
