import type { Database } from './database';
import { createUserRepository, type UserRepository } from './users';
import { createChannelRepository, type ChannelRepository } from './channels';
import { createCommandPermissionRepository, type CommandPermissionRepository } from './commandPermissions';
import { createChannelSettingsRepository, type ChannelSettingsRepository } from './channelSettings';
import { createChatCommandRepository, type ChatCommandRepository } from './chatCommands';
import { createChatEventRepository, type ChatEventRepository } from './chatEvents';
import { createChatTimerRepository, type ChatTimerRepository } from './chatTimers';
import { createChatListRepository, type ChatListRepository } from './chatLists';
import { createUserVariableRepository, type UserVariableRepository } from './userVariables';
import { createTokenRepository, type TokenRepository } from './tokensdb';
import { createDataTransfer, type DataTransfer } from './dataTransfer';

/**
 * Data access of the bot. Entry points build it once over an open connection and pass it down:
 * the core reaches it through ChannelContext.repos. Repositories with caches (permissions, channel
 * settings, chat commands) keep them per instance, never in module state.
 */
export interface Repositories {
  users: UserRepository;
  channels: ChannelRepository;
  permissions: CommandPermissionRepository;
  channelSettings: ChannelSettingsRepository;
  chatCommands: ChatCommandRepository;
  chatEvents: ChatEventRepository;
  chatTimers: ChatTimerRepository;
  chatLists: ChatListRepository;
  userVariables: UserVariableRepository;
  tokens: TokenRepository;
  dataTransfer: DataTransfer;
}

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
    chatCommands: createChatCommandRepository(db, { users, channelSettings, permissions }),
    chatEvents: createChatEventRepository(db),
    chatTimers: createChatTimerRepository(db),
    chatLists: createChatListRepository(db),
    userVariables: createUserVariableRepository(db),
    tokens: createTokenRepository(db, { users, channels }),
    dataTransfer: createDataTransfer(db, { permissions }),
  };
};
