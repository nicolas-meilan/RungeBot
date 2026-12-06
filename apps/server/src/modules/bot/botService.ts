import { BeforeApplicationShutdown, Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import logger from '@twitch-bot/core/utils/logger';
import { BotSupervisor } from '../../runtime/botSupervisor';
import { BotEventsServer } from '../../services/botEvents';
import { REPOSITORIES } from '../tokens';

/** Owns the BotSupervisor: loads the ready channels when the app starts and stops them on shutdown. */
@Injectable()
export class BotService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private supervisor: BotSupervisor | undefined;

  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(BotEventsServer) private readonly botEvents: BotEventsServer,
  ) {}

  /** Logins of the channels the bot runs. */
  get channelNames(): string[] {
    return this.supervisor?.channelNames ?? [];
  }

  /** Rejects when no channel is ready. The channels connect in the background. */
  async onApplicationBootstrap(): Promise<void> {
    const supervisor = await BotSupervisor.load(this.repos, this.botEvents);
    this.supervisor = supervisor;
    supervisor.start().catch((error: unknown) => {
      logger.error('Bot startup failed:', error);
      process.exitCode = 1;
    });
  }

  async beforeApplicationShutdown(): Promise<void> {
    const supervisor = this.supervisor;
    this.supervisor = undefined;
    await supervisor?.stop();
  }
}
