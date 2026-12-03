import {
  COMMANDS_RESPONSE_KEY,
  COMMANDS_SEPARATOR,
  MOD_COMMANDS_RESPONSE_KEY,
  ADMIN_COMMANDS_CONFIG,
  ALLOW_MODS_ADMIN_COMMANDS_KEY,
  USERS_ACTIONS_CONFIG,
  VIP_COMMANDS_RESPONSE_KEY,
} from "../configuration/chat";
import {
  getChatCommandAliases,
  getConfiguredChatCommandOwnerTwitchId,
} from '../db/chatCommands';
import { getChannelSettings } from '../db/channelSettings';
import { UserRole } from './userRoles';

type ChatKeyActionsType = (value?: string, userId?: string) => string | Promise<string>;

const CHAT_KEY_ACTIONS: {
  [command: string]: ChatKeyActionsType
} = {
  [COMMANDS_RESPONSE_KEY]: async (_value, userId) => [
    ...(userId ? getChatCommandAliases(userId, UserRole.BASIC) : []),
    ...USERS_ACTIONS_CONFIG,
  ].sort().join(COMMANDS_SEPARATOR),
  [MOD_COMMANDS_RESPONSE_KEY]: async () => {
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    return [
      ...getChatCommandAliases(ownerId, UserRole.MOD),
      ...(getChannelSettings(ownerId).allowModAdminCommands
        ? ADMIN_COMMANDS_CONFIG.filter((command) => command !== ALLOW_MODS_ADMIN_COMMANDS_KEY)
        : []),
    ].sort().join(COMMANDS_SEPARATOR);
  },
  [VIP_COMMANDS_RESPONSE_KEY]: async () => [
    ...getChatCommandAliases(getConfiguredChatCommandOwnerTwitchId(), UserRole.VIP),
  ].sort().join(COMMANDS_SEPARATOR),
};

export default CHAT_KEY_ACTIONS;
