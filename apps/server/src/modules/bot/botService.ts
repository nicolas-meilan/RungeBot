import { BeforeApplicationShutdown, Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import type { ChannelStatus } from '@runge-bot/contracts/channels';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import type { AccountTokenStore } from '@runge-bot/twitch/auth';
import { BotSupervisor } from '../../runtime/botSupervisor';
import { BotEventsServer } from '../../services/botEvents';
import { EventBus } from '../../services/eventBus';
import type { ServerNotices } from '../../services/serverNotices';
import { ACCOUNT_TOKENS, REPOSITORIES, SERVER_NOTICES } from '../tokens';
import type { BotControl } from './botControl';

/**
 * Owns the BotSupervisor: loads the ready channels when the app starts (there may be none), starts
 * the ones that become ready later, and stops them on shutdown. Publishes each channel's status and
 * what the chat changes in it.
 */
@Injectable()
export class BotService implements BotControl, OnApplicationBootstrap, BeforeApplicationShutdown {
  private supervisor: BotSupervisor | undefined;

  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(BotEventsServer) private readonly botEvents: BotEventsServer,
    @Inject(ACCOUNT_TOKENS) private readonly tokens: AccountTokenStore,
    @Inject(EventBus) private readonly events: EventBus,
    @Inject(SERVER_NOTICES) private readonly notices: ServerNotices,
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
      onStatusChange: (channelId, status) => this.events.publish({ type: 'channel.status', channelId, status }),
      onChannelChange: (channelId, resource) => this.events.publish({ type: 'channel.changed', channelId, resource }),
      onChannelFailed: (channel) => this.notices({ kind: 'channel-failed', channel: channel.name }),
    });
    this.supervisor = supervisor;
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
    return this.supervisor?.getChannelStatus(channelId) ?? { running: false, online: false };
  }

  async beforeApplicationShutdown(): Promise<void> {
    const supervisor = this.supervisor;
    this.supervisor = undefined;
    await supervisor?.stop();
  }
}
