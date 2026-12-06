import { DynamicModule, Global, Module } from '@nestjs/common';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import { BotEventsServer } from '../services/botEvents';
import { REPOSITORIES } from './tokens';

/** What both the bot and the API use: the repositories and the overlay events server. */
@Global()
@Module({})
export class SharedModule {
  static register(repos: Repositories): DynamicModule {
    return {
      module: SharedModule,
      providers: [
        { provide: REPOSITORIES, useValue: repos },
        { provide: BotEventsServer, useFactory: () => new BotEventsServer(repos.channels) },
      ],
      exports: [REPOSITORIES, BotEventsServer],
    };
  }
}
