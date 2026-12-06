import { Module } from '@nestjs/common';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import logger from '@twitch-bot/core/utils/logger';
import type { AccountTokenStore } from '@twitch-bot/twitch/auth';
import { LoginFlow } from '@twitch-bot/twitch/loginFlow';
import type { BotControl } from '../bot/botControl';
import { ACCOUNT_TOKENS, BOT_CONTROL, REPOSITORIES } from '../tokens';
import { AuthController } from './authController';
import { HealthController } from './healthController';
import { OverlayController } from './overlayController';
import { OverlayEventsGateway } from './overlayEventsGateway';

/** A login flow that starts each channel it leaves ready, when the bot runs in this process. */
const createLoginFlow = (repos: Repositories, tokens: AccountTokenStore, bot?: BotControl): LoginFlow => new LoginFlow(repos, tokens, {
  onChannelReady: (channelId) => {
    if (bot) return bot.startChannel(channelId);
    logger.warn('The bot does not run in this process: restart it to start the channel.');
    return undefined;
  },
});

/** Everything served over HTTP: health, Twitch logins, the overlay pages, and the overlay events WebSocket. */
@Module({
  controllers: [HealthController, AuthController, OverlayController],
  providers: [
    OverlayEventsGateway,
    {
      provide: LoginFlow,
      useFactory: createLoginFlow,
      inject: [REPOSITORIES, ACCOUNT_TOKENS, { token: BOT_CONTROL, optional: true }],
    },
  ],
})
export class ApiModule {}
