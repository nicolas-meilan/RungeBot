import { DynamicModule, Global, Module } from '@nestjs/common';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { CommandExecutedEvent } from '@runge-bot/core/domain/channel';
import { BotEventsServer } from '../services/botEvents';
import { EventBus } from '../services/eventBus';
import { createAxiosHttpClient } from '../services/httpClient';
import { MusicAnnouncer } from '../services/musicAnnouncer';
import { MusicPlayers } from '../services/musicPlayers';
import { createServices } from '@runge-bot/core/useCases/index';
import type { ServerNotices } from '../services/serverNotices';
import type { ServerTelemetry } from '../services/telemetry';
import { createAccountTokenStore } from '@runge-bot/twitch/auth';
import type { UsageStats, UsageCounter } from '../services/usageStats';
import { ACCOUNT_TOKENS, REPOSITORIES, SERVER_NOTICES, TELEMETRY, USAGE_STATS } from './tokens';

/** What each source of a run counts as. */
const RUN_COUNTERS: Record<CommandExecutedEvent['source'], UsageCounter> = {
  chat: 'chat_commands',
  event: 'twitch_events',
  command: 'other_runs',
};

/**
 * What both the bot and the API use: the repositories, the token store, the overlay events server, the panel events
 * bus, the music players, where the notices for the user go, the telemetry, and the usage counters.
 */
@Global()
@Module({})
export class SharedModule {
  static register(repos: Repositories, notices: ServerNotices, telemetry: ServerTelemetry, usage: UsageStats): DynamicModule {
    return {
      module: SharedModule,
      providers: [
        { provide: REPOSITORIES, useValue: repos },
        { provide: SERVER_NOTICES, useValue: notices },
        { provide: TELEMETRY, useValue: telemetry },
        { provide: USAGE_STATS, useValue: usage },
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
        MusicAnnouncer,
        {
          provide: MusicPlayers,
          useFactory: (events: EventBus, announcer: MusicAnnouncer) => {
            const changed = (channelId: number) => events.publish({ type: 'channel.changed', channelId, resource: 'music' });
            const { music } = createServices(repos, {
              http: createAxiosHttpClient(),
              onChange: (channelId) => {
                void players.sync(channelId);
                changed(channelId);
              },
            });
            const players = new MusicPlayers(music, {
              announce: (channelId, message) => announcer.say(channelId, message),
              onChange: changed,
            });
            return players;
          },
          inject: [EventBus, MusicAnnouncer],
        },
        {
          provide: BotEventsServer,
          useFactory: (events: EventBus, players: MusicPlayers) => new BotEventsServer(repos.channels, repos.overlay, {
            listener: players,
            onConnectionsChange: (channelId) => {
              events.publish({ type: 'channel.changed', channelId, resource: 'overlay-connections' });
              events.publish({ type: 'channel.changed', channelId, resource: 'music' });
            },
            onCommandExecuted: (channelId, { command, source, response }) => {
              usage.count(channelId, RUN_COUNTERS[source]);
              events.publish({ type: 'command.executed', channelId, command, source, response });
            },
            onOverlayAlert: (channelId) => usage.count(channelId, 'overlay_alerts'),
          }),
          inject: [EventBus, MusicPlayers],
        },
      ],
      exports: [REPOSITORIES, SERVER_NOTICES, TELEMETRY, USAGE_STATS, ACCOUNT_TOKENS, BotEventsServer, EventBus, MusicPlayers, MusicAnnouncer],
    };
  }
}
