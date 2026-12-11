import { DynamicModule, Global, Module } from '@nestjs/common';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Telemetry } from '@runge-bot/core/domain/telemetry';
import { BotEventsServer } from '../services/botEvents';
import { EventBus } from '../services/eventBus';
import type { ServerNotices } from '../services/serverNotices';
import { createAccountTokenStore } from '@runge-bot/twitch/auth';
import { ACCOUNT_TOKENS, REPOSITORIES, SERVER_NOTICES, TELEMETRY } from './tokens';

/**
 * What both the bot and the API use: the repositories, the token store, the overlay events server, the panel events
 * bus, where the notices for the user go, and the telemetry.
 */
@Global()
@Module({})
export class SharedModule {
  static register(repos: Repositories, notices: ServerNotices, telemetry: Telemetry): DynamicModule {
    return {
      module: SharedModule,
      providers: [
        { provide: REPOSITORIES, useValue: repos },
        { provide: SERVER_NOTICES, useValue: notices },
        { provide: TELEMETRY, useValue: telemetry },
        {
          provide: ACCOUNT_TOKENS,
          useFactory: () => createAccountTokenStore(repos, {
            onLoginExpired: (account) => {
              // Which account it was stays in the log and the notice: telemetry only counts it.
              telemetry.track('login_expired');
              notices({ kind: 'login-expired', account: account.twitchUsername });
            },
          }),
        },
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
      exports: [REPOSITORIES, SERVER_NOTICES, TELEMETRY, ACCOUNT_TOKENS, BotEventsServer, EventBus],
    };
  }
}
