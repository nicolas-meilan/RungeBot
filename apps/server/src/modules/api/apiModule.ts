import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { createServices } from '@runge-bot/core/useCases/index';
import { createOverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import logger from '@runge-bot/core/utils/logger';
import type { AccountTokenStore } from '@runge-bot/twitch/auth';
import { DeviceLoginFlow } from '@runge-bot/twitch/deviceLogin';
import { LoginFlow } from '@runge-bot/twitch/loginFlow';
import { PanelLoginFlow, readModeratedChannels } from '@runge-bot/twitch/panelLogin';
import { createAxiosHttpClient } from '../../services/httpClient';
import { GiveawayStage } from '../../services/giveawayStage';
import { MusicPlayers } from '../../services/musicPlayers';
import type { BotControl } from '../bot/botControl';
import type { UsageStats } from '../../services/usageStats';
import { ACCOUNT_TOKENS, BOT_CONTROL, OVERLAY_ASSETS, REPOSITORIES, SERVICES, USAGE_STATS } from '../tokens';
import { AccountLoginGuard } from './accountLoginGuard';
import { AuthController } from './authController';
import { ChannelChanges } from './channelChanges';
import { DeviceLoginController, DeviceLoginGuard } from './deviceLoginController';
import { ChannelChangesInterceptor } from './channelChangesInterceptor';
import { AiHelperController } from './channels/aiHelperController';
import { BotController } from './channels/botController';
import { ChannelController } from './channels/channelController';
import { CommandsController } from './channels/commandsController';
import { TemplatesController } from './channels/templatesController';
import { DiscordController } from './channels/discordController';
import { EventsController } from './channels/eventsController';
import { GiveawaysController } from './channels/giveawaysController';
import { ListsController } from './channels/listsController';
import { MusicController } from './channels/musicController';
import { ReactionsController } from './channels/reactionsController';
import { SettingsController } from './channels/settingsController';
import { TimersController } from './channels/timersController';
import { VariablesController } from './channels/variablesController';
import { HealthController } from './healthController';
import { OverlayController } from './overlayController';
import { OverlayAssetController } from './overlayAssetController';
import { OverlayPanelController } from './channels/overlayController';
import { OverlayAppPages } from './overlayAppPages';
import { OverlayEventsGateway } from './overlayEventsGateway';
import { ChannelActivity } from './channelActivity';
import { PanelAccess } from './panelAccess';
import { PanelEventsGateway } from './panelEventsGateway';
import { PanelGuard } from './panelGuard';
import { PanelPages } from './panelPages';
import { PanelSessions } from './panelSessions';
import { SessionController } from './sessionController';

/** A login flow that starts each channel it leaves ready, when the bot runs in this process. */
const createLoginFlow = (repos: Repositories, tokens: AccountTokenStore, bot?: BotControl): LoginFlow => new LoginFlow(repos, tokens, {
  onChannelReady: (channelId) => {
    if (bot) return bot.startChannel(channelId);
    logger.warn('The bot does not run in this process: restart it to start the channel.');
    return undefined;
  },
});

/**
 * Everything served over HTTP: health, Twitch logins, the panel API (/api) and its events WebSocket,
 * the overlay pages, the overlay events WebSocket, and the panel (apps/web) at /.
 */
@Module({
  controllers: [
    HealthController, AuthController, DeviceLoginController, SessionController, OverlayController, OverlayAssetController,
    OverlayPanelController,
    CommandsController, TemplatesController, ReactionsController, EventsController, TimersController, ListsController, VariablesController, SettingsController,
    DiscordController, ChannelController, BotController, AiHelperController, MusicController, GiveawaysController,
  ],
  providers: [
    OverlayEventsGateway,
    { provide: OVERLAY_ASSETS, useFactory: (repos: Repositories) => createOverlayAssetLibrary(repos.overlay), inject: [REPOSITORIES] },
    PanelEventsGateway,
    PanelPages,
    OverlayAppPages,
    PanelGuard,
    ChannelActivity,
    AccountLoginGuard,
    DeviceLoginGuard,
    ChannelChanges,
    { provide: APP_INTERCEPTOR, useClass: ChannelChangesInterceptor },
    {
      provide: PanelSessions,
      useFactory: (repos: Repositories, tokens: AccountTokenStore) => new PanelSessions(
        repos.panelSessions,
        (account) => readModeratedChannels(tokens, account),
      ),
      inject: [REPOSITORIES, ACCOUNT_TOKENS],
    },
    { provide: PanelLoginFlow, useFactory: () => new PanelLoginFlow() },
    { provide: PanelAccess, useFactory: (repos: Repositories) => new PanelAccess(repos), inject: [REPOSITORIES] },
    {
      provide: SERVICES,
      // The interceptor tells the panels of every change; the overlay has to hear of the ones of the music and the giveaways.
      useFactory: (repos: Repositories, players: MusicPlayers, giveaways: GiveawayStage, usage: UsageStats) => createServices(repos, {
        http: createAxiosHttpClient(),
        onMusicUsage: usage.count,
        onChange: (channelId, change) => {
          if (change === 'music') void players.sync(channelId);
          else if (change === 'giveaways') giveaways.sync(channelId);
        },
      }),
      inject: [REPOSITORIES, MusicPlayers, GiveawayStage, USAGE_STATS],
    },
    {
      provide: LoginFlow,
      useFactory: createLoginFlow,
      inject: [REPOSITORIES, ACCOUNT_TOKENS, { token: BOT_CONTROL, optional: true }],
    },
    { provide: DeviceLoginFlow, useFactory: (logins: LoginFlow) => new DeviceLoginFlow(logins), inject: [LoginFlow] },
  ],
})
export class ApiModule {}
