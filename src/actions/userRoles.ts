import { ChatUser } from '../domain/chat';
import { ChannelContext } from '../domain/channel';
import {
  areCommandRolesCompatible,
  roleHasCommandAccess,
} from '../db/commandPermissions';

export const ACTION_NOT_ALLOWED = 'You are not allowed to do that';

export enum UserRole {
  BASIC = 'BASIC',
  SUBSCRIPTOR = 'SUBSCRIPTOR',
  VIP = 'VIP',
  MOD = 'MOD',
  BOT = 'BOT',
  BROADCASTER = 'BROADCASTER'
}

/** The user's role in a channel: the channel's broadcaster and bot are recognized by username, everyone else by badges. */
export const getUserRole = (user: ChatUser, channel: ChannelContext): UserRole => {
  const username = user.username.toLowerCase();
  if (username === channel.broadcaster.twitchUsername) return UserRole.BROADCASTER;
  if (username === channel.bot.twitchUsername) return UserRole.BOT;

  if (user.isVip) return UserRole.VIP;
  if (user.isMod) return UserRole.MOD;
  if (user.isBroadcaster) return UserRole.BROADCASTER;

  // A user can be VIP, moderator, or broadcaster and also a subscriber.
  if (user.isSubscriber) return UserRole.SUBSCRIPTOR;

  return UserRole.BASIC;
};

export const userHasAccess = (user: ChatUser, roleToCompare: UserRole, channel: ChannelContext) => {
  const userRole = getUserRole(user, channel);

  return roleHasCommandAccess(userRole, roleToCompare);
};

export const isCommandRoleCompatible = areCommandRolesCompatible;
