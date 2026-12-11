import { DynamicModule, Module } from '@nestjs/common';
import type { ServerMode } from '@runge-bot/config/appConfig';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { ServerNotices } from '../services/serverNotices';
import type { ServerTelemetry } from '../services/telemetry';
import type { UsageStats } from '../services/usageStats';
import { ApiModule } from './api/apiModule';
import { BotModule } from './bot/botModule';
import { SharedModule } from './sharedModule';

/** The modules of one server mode: `all` runs the API and the bot, `api` and `bot` only one of them. */
@Module({})
export class AppModule {
  static forMode(mode: ServerMode, repos: Repositories, notices: ServerNotices, telemetry: ServerTelemetry, usage: UsageStats): DynamicModule {
    return {
      module: AppModule,
      imports: [
        SharedModule.register(repos, notices, telemetry, usage),
        ...(mode === 'bot' ? [] : [ApiModule]),
        ...(mode === 'api' ? [] : [BotModule]),
      ],
    };
  }
}
