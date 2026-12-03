import { ActionsType } from './type';

// Moderator list primitives (!cleanlist, !liston, !listoff) are implemented in BROADCASTER_ACTIONS;
// the dispatcher falls back to that map for every command in MODS_ACTIONS_CONFIG.
const MOD_ACTIONS: {
  [command: string]: ActionsType;
} = {};

export default MOD_ACTIONS;
