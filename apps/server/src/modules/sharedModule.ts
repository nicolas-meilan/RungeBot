import logger from '@runge-bot/core/utils/logger';
import { DynamicModule, Global, Module } from '@nestjs/common';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { CommandExecutedEvent } from '@runge-bot/core/domain/channel';
import { BotEventsServer } from '../services/botEvents';
import { EventBus } from '../services/eventBus';
import { createAxiosHttpClient } from '../services/httpClient';
import { BattleCatalog } from '../services/battleCatalog';
import { createWinnerAnnouncer } from '../services/discordWinner';
import { GiveawayStage } from '../services/giveawayStage';
import { ChatAnnouncer } from '../services/chatAnnouncer';
import { MusicPlayers } from '../services/musicPlayers';
import { createServices } from '@runge-bot/core/useCases/index';
import type { ServerNotices } from '../services/serverNotices';
import type { ServerTelemetry } from '../services/telemetry';
import { createAccountTokenStore, type AccountTokenStore } from '@runge-bot/twitch/auth';
import { fetchAvatars } from '@runge-bot/twitch/avatars';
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
 * bus, the music players, the giveaways, where the notices for the user go, the telemetry, and the usage counters.
 */
@Global()
@Module({})
export class SharedModule {
  static register(repos: Repositories, notices: ServerNotices, telemetry: ServerTelemetry, usage: UsageStats): DynamicModule {
    const readyChannel = async (channelId: number) => (await repos.channels.getReadyChannels()).find(({ broadcaster }) => broadcaster.id === channelId);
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
        ChatAnnouncer,
        {
          provide: MusicPlayers,
          useFactory: (events: EventBus, announcer: ChatAnnouncer) => {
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
          inject: [EventBus, ChatAnnouncer],
        },
        BattleCatalog,
        {
          provide: GiveawayStage,
          useFactory: (events: EventBus, announcer: ChatAnnouncer, players: MusicPlayers, tokens: AccountTokenStore, battles: BattleCatalog) => (
            new GiveawayStage(createServices(repos).giveaways, repos.giveaways, {
              won: (channelId, giveaway) => { void createWinnerAnnouncer({ repos, battles, countPeople: createServices(repos).giveaways.countPeople })(channelId, giveaway); },
              announce: (channelId, message) => announcer.say(channelId, message),
              onChange: (channelId) => events.publish({ type: 'channel.changed', channelId, resource: 'giveaways' }),
              holdMusic: (channelId, hold) => players.hold(channelId, hold),
              fetchAvatars: async (channelId, twitchIds) => {
                const channel = await readyChannel(channelId);
                const accessToken = channel && (await tokens.get(channel.bot))?.access_token;
                return accessToken ? fetchAvatars(twitchIds, accessToken) : undefined;
              },
              fetchStreamer: async (channelId) => {
                const channel = await readyChannel(channelId);
                if (!channel) return undefined;
                const { twitchId, twitchUsername } = channel.broadcaster;
                const accessToken = (await tokens.get(channel.bot))?.access_token;
                const avatar = accessToken ? (await fetchAvatars([twitchId], accessToken))?.get(twitchId) : undefined;
                return { name: twitchUsername, ...(avatar ? { avatar } : {}) };
              },
            })
          ),
          inject: [EventBus, ChatAnnouncer, MusicPlayers, ACCOUNT_TOKENS, BattleCatalog],
        },
        {
          provide: BotEventsServer,
          useFactory: (events: EventBus, players: MusicPlayers, stage: GiveawayStage) => new BotEventsServer(repos.channels, repos.overlay, {
            onOverlayOpened: (channelId) => {
              repos.channels.markOverlayUsed(channelId).catch((error: unknown) => logger.error('Could not remember the overlay:', error));
            },
            listeners: [players, stage],
            onConnectionsChange: (channelId) => {
              events.publish({ type: 'channel.changed', channelId, resource: 'overlay-connections' });
              events.publish({ type: 'channel.changed', channelId, resource: 'music' });
              events.publish({ type: 'channel.changed', channelId, resource: 'giveaways' });
            },
            onCommandExecuted: (channelId, { command, source, response }) => {
              usage.count(channelId, RUN_COUNTERS[source]);
              events.publish({ type: 'command.executed', channelId, command, source, response });
            },
            isPanelKey: (channelId, key) => players.isPanelKey(channelId, key),
            onOverlayAlert: (channelId) => usage.count(channelId, 'overlay_alerts'),
          }),
          inject: [EventBus, MusicPlayers, GiveawayStage],
        },
      ],
      exports: [REPOSITORIES, SERVER_NOTICES, TELEMETRY, USAGE_STATS, ACCOUNT_TOKENS, BotEventsServer, EventBus, MusicPlayers, ChatAnnouncer, GiveawayStage, BattleCatalog],
    };
  }
}
