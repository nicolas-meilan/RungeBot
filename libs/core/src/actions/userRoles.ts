import { ChatUser } from '../domain/chat';
import { ChannelContext } from '../domain/channel';

export const ACTION_NOT_ALLOWED = 'You are not allowed to do that';

export enum UserRole {
  BASIC = 'BASIC',
  SUBSCRIPTOR = 'SUBSCRIPTOR',
  VIP = 'VIP',
  MOD = 'MOD',
  BOT = 'BOT',
  BROADCASTER = 'BROADCASTER'
}

/**
 * The roles a command lets in, each on its own: a user runs it when one of their roles is listed.
 * BASIC is everyone (and then the only one listed); the broadcaster always runs everything and is never
 * listed, so an empty list means only the broadcaster.
 */
export type AllowedRoles = readonly UserRole[];

/** The roles a command can list, in the order they are shown and stored. */
export const COMMAND_ROLE_ORDER: readonly UserRole[] = [
  UserRole.BASIC,
  UserRole.SUBSCRIPTOR,
  UserRole.VIP,
  UserRole.MOD,
  UserRole.BOT,
];

/** Allowed roles without repeats, in order, without the broadcaster; BASIC alone when it is there. */
export const normalizeAllowedRoles = (roles: Iterable<UserRole>): UserRole[] => {
  const set = new Set(roles);
  if (set.has(UserRole.BASIC)) return [UserRole.BASIC];
  return COMMAND_ROLE_ORDER.filter((role) => set.has(role));
};

/**
 * The allowed roles that let in the same people as a single required role did, when each role also let in
 * the ones above it (BASIC < SUBSCRIPTOR < VIP < MOD < BOT < BROADCASTER). Built-in commands still have a
 * required role; imports of older exports bring one.
 */
export const allowedRolesFromRequiredRole = (role: UserRole): UserRole[] => {
  switch (role) {
  case UserRole.BASIC: return [UserRole.BASIC];
  case UserRole.SUBSCRIPTOR: return [UserRole.SUBSCRIPTOR, UserRole.VIP, UserRole.MOD, UserRole.BOT];
  case UserRole.VIP: return [UserRole.VIP, UserRole.MOD, UserRole.BOT];
  case UserRole.MOD: return [UserRole.MOD, UserRole.BOT];
  case UserRole.BOT: return [UserRole.BOT];
  case UserRole.BROADCASTER: return [];
  }
};

const isChannelBroadcaster = (user: ChatUser, channel: ChannelContext): boolean => (
  user.username.toLowerCase() === channel.broadcaster.twitchUsername || user.isBroadcaster
);

/**
 * Every role of a user in a channel: the broadcaster and the bot are recognized by username, the rest by
 * badges, and a user may have several (a moderator who is also a subscriber). Everyone is BASIC.
 */
export const getUserRoles = (user: ChatUser, channel: ChannelContext): Set<UserRole> => {
  const roles = new Set<UserRole>([UserRole.BASIC]);
  if (isChannelBroadcaster(user, channel)) roles.add(UserRole.BROADCASTER);
  else if (user.username.toLowerCase() === channel.bot.twitchUsername) roles.add(UserRole.BOT);
  if (user.isSubscriber) roles.add(UserRole.SUBSCRIPTOR);
  if (user.isVip) roles.add(UserRole.VIP);
  if (user.isMod) roles.add(UserRole.MOD);
  return roles;
};

export const isBroadcasterUser = (user: ChatUser, channel: ChannelContext): boolean => (
  getUserRoles(user, channel).has(UserRole.BROADCASTER)
);

/** Whether the user can run something with these allowed roles: the broadcaster always can. */
export const userHasAccess = (user: ChatUser, allowedRoles: AllowedRoles, channel: ChannelContext): boolean => {
  const roles = getUserRoles(user, channel);
  if (roles.has(UserRole.BROADCASTER) || allowedRoles.includes(UserRole.BASIC)) return true;
  return allowedRoles.some((role) => roles.has(role));
};

/** Whether everyone a command lets in is also let into the one it calls. */
export const areAllowedRolesCompatible = (parent: AllowedRoles, referenced: AllowedRoles): boolean => {
  if (referenced.includes(UserRole.BASIC)) return true;
  if (parent.includes(UserRole.BASIC)) return false;
  return parent.every((role) => referenced.includes(role));
};

/** Who can run something with these allowed roles, with the stored description of each role. */
export const describeAllowedRoles = (channel: ChannelContext, allowedRoles: AllowedRoles): string => {
  const roles = normalizeAllowedRoles(allowedRoles);
  const describe = (role: UserRole) => channel.repos.permissions.getCommandPermissionDescription(role);
  if (roles.length === 0) return describe(UserRole.BROADCASTER);
  return roles.map(describe).join(', ');
};
