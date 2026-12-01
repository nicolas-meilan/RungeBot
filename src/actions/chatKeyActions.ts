import { fetchJokes } from "../services/jokes";
import { fetchCurrentRank, parseValorantPlayer } from "../services/valorant";

import {
  COMMANDS_RESPONSE_KEY,
  COMMANDS_SEPARATOR,
  JOKES_KEY,
  MOD_COMMANDS_RESPONSE_KEY,
  MODS_ACTIONS_CONFIG,
  PLAYERS_KEY,
  USERS_ACTIONS_CONFIG,
  VALORANT_LAST_RANKED_RESPONSE_KEY,
  VALORANT_RANK_RESPONSE_KEY,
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
  [VALORANT_RANK_RESPONSE_KEY]: async (value?: string) => {
    const valorantInfo = await fetchCurrentRank(value);

    return valorantInfo.currenttierpatched;
  },
  [VALORANT_LAST_RANKED_RESPONSE_KEY]: async (value?: string) => {
    const valorantInfo = await fetchCurrentRank(value);
    const playerLabel = parseValorantPlayer(value).label;
    const isPositive = valorantInfo.mmr_change_to_last_game >= 0;

    return `${isPositive
      ? `🎉 Ahora sí, ${playerLabel} ganó`
      : `💔 Uh, ${playerLabel} perdió`} ${Math.abs(valorantInfo.mmr_change_to_last_game)} puntos ${isPositive
      ? '🏆'
      : '😭'}`;
  },
  [JOKES_KEY]: fetchJokes,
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
