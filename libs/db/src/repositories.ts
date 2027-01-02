import type { Database } from './database';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { createUserRepository } from './users';
import { createChannelRepository } from './channels';
import { createDiscordRepository } from './discord';
import { createCommandPermissionRepository } from './commandPermissions';
import { createChannelSettingsRepository } from './channelSettings';
import { createChatCommandRepository } from './chatCommands';
import { createChatEventRepository } from './chatEvents';
import { createChatReactionRepository } from './chatReactions';
import { createChatTimerRepository } from './chatTimers';
import { createChatListRepository } from './chatLists';
import { createUserVariableRepository } from './userVariables';
import { createTokenRepository } from './tokensdb';
import { createPanelSessionRepository } from './panelSessions';
import { createDataTransfer } from './dataTransfer';
import { createGiveawayRepository } from './giveaways';
import { createMusicRepository } from './music';
import { createOverlayRepository } from './overlays';
import { createStreamSummaryRepository } from './streamSummary';
import { createTelemetryRepository } from './telemetry';

/**
 * Builds the repositories (the storage ports of @runge-bot/core/domain/ports) over an open connection.
 * Repositories with caches (permissions, channel settings, chat commands) keep them per instance,
 * never in module state.
 */
export const createRepositories = (db: Database): Repositories => {
  const users = createUserRepository(db);
  const channels = createChannelRepository(db, { users });
  const permissions = createCommandPermissionRepository(db);
  const channelSettings = createChannelSettingsRepository(db, { permissions });
  return {
    users,
    channels,
    permissions,
    channelSettings,
    chatCommands: createChatCommandRepository(db, { channelSettings, permissions }),
    chatEvents: createChatEventRepository(db),
    chatReactions: createChatReactionRepository(db),
    chatTimers: createChatTimerRepository(db),
    chatLists: createChatListRepository(db),
    userVariables: createUserVariableRepository(db),
    tokens: createTokenRepository(db, { users }),
    panelSessions: createPanelSessionRepository(db),
    overlay: createOverlayRepository(db),
    music: createMusicRepository(db, { permissions }),
    giveaways: createGiveawayRepository(db, { permissions }),
    dataTransfer: createDataTransfer(db, { permissions }),
    telemetry: createTelemetryRepository(db),
    streamSummary: createStreamSummaryRepository(db),
    discord: createDiscordRepository(db),
  };
};
