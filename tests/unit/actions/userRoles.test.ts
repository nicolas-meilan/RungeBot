import { describe, expect, it, vi } from 'vitest';
import { CHAT_USERS, chatUser } from '../../helpers/chat';

const permissions = vi.hoisted(() => ({
  roleHasCommandAccess: vi.fn(),
  areCommandRolesCompatible: vi.fn(),
}));
vi.mock('../../../src/db/commandPermissions', () => permissions);

import {
  ACTION_NOT_ALLOWED,
  getUserRole,
  isCommandRoleCompatible,
  UserRole,
  userHasAccess,
} from '../../../src/actions/userRoles';
import { setBotAccount } from '../../../src/services/twitch/accounts';

describe('getUserRole', () => {
  it('recognizes the configured broadcaster and the stored bot by username, ignoring case', () => {
    setBotAccount({ twitchId: '2002', twitchUsername: 'botty' });
    expect(getUserRole(chatUser({ username: 'STREAMER' }))).toBe(UserRole.BROADCASTER);
    expect(getUserRole(chatUser({ username: 'Botty' }))).toBe(UserRole.BOT);
  });

  it('uses the badges for everyone else', () => {
    expect(getUserRole(CHAT_USERS.mod)).toBe(UserRole.MOD);
    expect(getUserRole(CHAT_USERS.vip)).toBe(UserRole.VIP);
    expect(getUserRole(CHAT_USERS.subscriber)).toBe(UserRole.SUBSCRIPTOR);
    expect(getUserRole(chatUser({ username: 'other', isBroadcaster: true }))).toBe(UserRole.BROADCASTER);
  });

  it('gives VIP, moderator, and broadcaster badges priority over the subscription', () => {
    expect(getUserRole(chatUser({ username: 'x', isVip: true, isSubscriber: true }))).toBe(UserRole.VIP);
    expect(getUserRole(chatUser({ username: 'x', isMod: true, isSubscriber: true }))).toBe(UserRole.MOD);
  });

  it('falls back to BASIC without badges', () => {
    expect(getUserRole(CHAT_USERS.viewer)).toBe(UserRole.BASIC);
    expect(getUserRole(chatUser())).toBe(UserRole.BASIC);
  });
});

describe('userHasAccess', () => {
  it('asks the permission table whether the user role can use the required role', () => {
    permissions.roleHasCommandAccess.mockReturnValue(true);
    expect(userHasAccess(CHAT_USERS.mod, UserRole.VIP)).toBe(true);
    expect(permissions.roleHasCommandAccess).toHaveBeenCalledWith(UserRole.MOD, UserRole.VIP);

    permissions.roleHasCommandAccess.mockReturnValue(false);
    expect(userHasAccess(CHAT_USERS.viewer, UserRole.MOD)).toBe(false);
    expect(permissions.roleHasCommandAccess).toHaveBeenLastCalledWith(UserRole.BASIC, UserRole.MOD);
  });

  it('re-exports the role compatibility check and the public denial message', () => {
    expect(isCommandRoleCompatible).toBe(permissions.areCommandRolesCompatible);
    expect(ACTION_NOT_ALLOWED).toBe('You are not allowed to do that');
  });
});
