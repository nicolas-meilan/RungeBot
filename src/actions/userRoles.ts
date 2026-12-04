import tmi from 'tmi.js';
import {
  areCommandRolesCompatible,
  roleHasCommandAccess,
} from '../db/commandPermissions';
import { getBotUsername } from '../services/twitch/accounts';
import { getBroadcasterUsername } from '../config/activeChannel';

export const ACTION_NOT_ALLOWED = 'You are not allowed to do that';

export enum UserRole {
  BASIC = 'BASIC',
  SUBSCRIPTOR = 'SUBSCRIPTOR',
  VIP = 'VIP',
  MOD = 'MOD',
  BOT = 'BOT',
  BROADCASTER = 'BROADCASTER'
}

export const getUserRole = (userTags: tmi.ChatUserstate) => {
  const broadcaster = getBroadcasterUsername();
  if (broadcaster && userTags.username?.toLowerCase() === broadcaster) {
    return UserRole.BROADCASTER;
  }

  const botUsername = getBotUsername();
  if (botUsername && userTags.username?.toLowerCase() === botUsername) {
    return UserRole.BOT;
  }

  if (!userTags.badges) return UserRole.BASIC;

  if (userTags.badges.vip) return UserRole.VIP;
  if (userTags.badges.moderator) return UserRole.MOD;
  if (userTags.badges.broadcaster) return UserRole.BROADCASTER;

  // An user can be vip/mod/broadcaster and also subscriptor
  if (userTags.badges.subscriber) return UserRole.SUBSCRIPTOR;

  return UserRole.BASIC;
};

export const userHasAccess = (userTags: tmi.ChatUserstate, roleToCompare: UserRole) => {
  const userRole = getUserRole(userTags);

  return roleHasCommandAccess(userRole, roleToCompare);
};

export const isCommandRoleCompatible = areCommandRolesCompatible;
