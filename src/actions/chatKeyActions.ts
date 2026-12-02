import {
  COMMANDS_RESPONSE_KEY,
  COMMANDS_SEPARATOR,
  MOD_COMMANDS_RESPONSE_KEY,
  MODS_ACTIONS_CONFIG,
  PLAYERS_KEY,
  USERS_ACTIONS_CONFIG,
  VIP_ACTIONS_CONFIG,
  VIP_COMMANDS_RESPONSE_KEY,
} from "../configuration/chat";
import {
  getChatCommandAliases,
  getConfiguredChatCommandOwnerTwitchId,
} from '../db/chatCommands';
import { UserRole } from './userRoles';
import gameQueue from "../services/GameQueue";

type ChatKeyActionsType = (value?: string, userId?: string) => string | Promise<string>;

const CHAT_KEY_ACTIONS: {
  [command: string]: ChatKeyActionsType
} = {
  [COMMANDS_RESPONSE_KEY]: async (_value, userId) => [
    ...(userId ? getChatCommandAliases(userId, UserRole.BASIC) : []),
    ...USERS_ACTIONS_CONFIG,
  ].sort().join(COMMANDS_SEPARATOR),
  [PLAYERS_KEY]: () => gameQueue.getOrderedQueue(),
  [MOD_COMMANDS_RESPONSE_KEY]: async () => [
    ...getChatCommandAliases(getConfiguredChatCommandOwnerTwitchId(), UserRole.MOD),
    ...MODS_ACTIONS_CONFIG,
  ].sort().join(COMMANDS_SEPARATOR),
  [VIP_COMMANDS_RESPONSE_KEY]: async () => [
    ...getChatCommandAliases(getConfiguredChatCommandOwnerTwitchId(), UserRole.VIP),
    ...VIP_ACTIONS_CONFIG,
  ].sort().join(COMMANDS_SEPARATOR),
};

export default CHAT_KEY_ACTIONS;
