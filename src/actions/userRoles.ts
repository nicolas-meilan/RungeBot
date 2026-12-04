import { ChatUser } from '../domain/chat';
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

export const getUserRole = (user: ChatUser): UserRole => {
  const username = user.username.toLowerCase();
  const broadcaster = getBroadcasterUsername();
  if (broadcaster && username === broadcaster) return UserRole.BROADCASTER;

  const botUsername = getBotUsername();
  if (botUsername && username === botUsername) return UserRole.BOT;

  if (user.isVip) return UserRole.VIP;
  if (user.isMod) return UserRole.MOD;
  if (user.isBroadcaster) return UserRole.BROADCASTER;

  // A user can be VIP, moderator, or broadcaster and also a subscriber.
  if (user.isSubscriber) return UserRole.SUBSCRIPTOR;

  return UserRole.BASIC;
};

export const userHasAccess = (user: ChatUser, roleToCompare: UserRole) => {
  const userRole = getUserRole(user);

  return roleHasCommandAccess(userRole, roleToCompare);
};

export const isCommandRoleCompatible = areCommandRolesCompatible;
