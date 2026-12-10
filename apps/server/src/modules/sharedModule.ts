import { DynamicModule, Global, Module } from '@nestjs/common';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { BotEventsServer } from '../services/botEvents';
import { EventBus } from '../services/eventBus';
import { createAccountTokenStore } from '@runge-bot/twitch/auth';
import { ACCOUNT_TOKENS, REPOSITORIES } from './tokens';

/** What both the bot and the API use: the repositories, the token store, the overlay events server, and the panel events bus. */
@Global()
@Module({})
export class SharedModule {
  static register(repos: Repositories): DynamicModule {
    return {
      module: SharedModule,
      providers: [
        { provide: REPOSITORIES, useValue: repos },
        { provide: ACCOUNT_TOKENS, useFactory: () => createAccountTokenStore(repos) },
        { provide: EventBus, useFactory: () => new EventBus() },
        {
          provide: BotEventsServer,
          useFactory: (events: EventBus) => new BotEventsServer(repos.channels, repos.overlay, {
            onCommandExecuted: (channelId, { command, source, response }) => events.publish({
              type: 'command.executed', channelId, command, source, response,
            }),
          }),
          inject: [EventBus],
        },
      ],
      exports: [REPOSITORIES, ACCOUNT_TOKENS, BotEventsServer, EventBus],
    };
  }
}
