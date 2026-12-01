import tmi from 'tmi.js';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';
const BOT_USERNAME = process.env.BOT_USERNAME || '';

export enum UserRole {
  BASIC = 'BASIC',
  SUBSCRIPTOR = 'SUBSCRIPTOR',
  VIP = 'VIP',
  MOD = 'MOD',
  BOT = 'BOT',
  BROADCASTER = 'BROADCASTER'
}

export const USER_ROLE_ACCESS_CONFIG = {
  [UserRole.BASIC]: [
    UserRole.BASIC,
    UserRole.VIP,
    UserRole.SUBSCRIPTOR,
    UserRole.MOD,
    UserRole.BOT,
    UserRole.BROADCASTER,
  ],
  [UserRole.SUBSCRIPTOR]: [
    UserRole.SUBSCRIPTOR,
    UserRole.VIP,
    UserRole.MOD,
    UserRole.BOT,
    UserRole.BROADCASTER,
  ],
  [UserRole.VIP]: [
    UserRole.VIP,
    UserRole.MOD,
    UserRole.BOT,
    UserRole.BROADCASTER,
  ],
  [UserRole.BOT]: [
    UserRole.BOT,
    UserRole.BROADCASTER,
  ],
  [UserRole.MOD]: [
    UserRole.MOD,
    UserRole.BOT,
    UserRole.BROADCASTER,
  ],
  [UserRole.BROADCASTER]: [
    UserRole.BROADCASTER,
  ],
};

export const getUserRole = (userTags: tmi.ChatUserstate) => {
  if (BROADCAST_USERNAME && userTags.username?.toLowerCase() === BROADCAST_USERNAME.toLowerCase()) {
    return UserRole.BROADCASTER;
  }

  if (BOT_USERNAME && userTags.username?.toLowerCase() === BOT_USERNAME.toLowerCase()) {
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

  return USER_ROLE_ACCESS_CONFIG[roleToCompare].includes(userRole);
};

export const isCommandRoleCompatible = (commandRole: UserRole, referencedCommandRole: UserRole): boolean => (
  USER_ROLE_ACCESS_CONFIG[commandRole].every(
    (role) => USER_ROLE_ACCESS_CONFIG[referencedCommandRole].includes(role),
  )
);
