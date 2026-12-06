import { DynamicModule, Global, Module } from '@nestjs/common';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import { BotEventsServer } from '../services/botEvents';
import { createAccountTokenStore } from '@twitch-bot/twitch/auth';
import { ACCOUNT_TOKENS, REPOSITORIES } from './tokens';

/** What both the bot and the API use: the repositories, the token store, and the overlay events server. */
@Global()
@Module({})
export class SharedModule {
  static register(repos: Repositories): DynamicModule {
    return {
      module: SharedModule,
      providers: [
        { provide: REPOSITORIES, useValue: repos },
        { provide: ACCOUNT_TOKENS, useFactory: () => createAccountTokenStore(repos) },
        { provide: BotEventsServer, useFactory: () => new BotEventsServer(repos.channels) },
      ],
      exports: [REPOSITORIES, ACCOUNT_TOKENS, BotEventsServer],
    };
  }
}
