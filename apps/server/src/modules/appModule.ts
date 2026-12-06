import { DynamicModule, Module } from '@nestjs/common';
import type { ServerMode } from '@twitch-bot/config/appConfig';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import { ApiModule } from './api/apiModule';
import { BotModule } from './bot/botModule';
import { SharedModule } from './sharedModule';

/** The modules of one server mode: `all` runs the API and the bot, `api` and `bot` only one of them. */
@Module({})
export class AppModule {
  static forMode(mode: ServerMode, repos: Repositories): DynamicModule {
    return {
      module: AppModule,
      imports: [
        SharedModule.register(repos),
        ...(mode === 'bot' ? [] : [ApiModule]),
        ...(mode === 'api' ? [] : [BotModule]),
      ],
    };
  }
}
