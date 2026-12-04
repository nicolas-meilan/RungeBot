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
import { createTestChannel } from '../../helpers/app';

const channel = createTestChannel();

describe('getUserRole', () => {
  it("recognizes the channel's broadcaster and bot by username, ignoring case", () => {
    expect(getUserRole(chatUser({ username: 'STREAMER' }), channel)).toBe(UserRole.BROADCASTER);
    expect(getUserRole(chatUser({ username: 'Botty' }), channel)).toBe(UserRole.BOT);
  });

  it('uses the badges for everyone else', () => {
    expect(getUserRole(CHAT_USERS.mod, channel)).toBe(UserRole.MOD);
    expect(getUserRole(CHAT_USERS.vip, channel)).toBe(UserRole.VIP);
    expect(getUserRole(CHAT_USERS.subscriber, channel)).toBe(UserRole.SUBSCRIPTOR);
    expect(getUserRole(chatUser({ username: 'other', isBroadcaster: true }), channel)).toBe(UserRole.BROADCASTER);
  });

  it('gives VIP, moderator, and broadcaster badges priority over the subscription', () => {
    expect(getUserRole(chatUser({ username: 'x', isVip: true, isSubscriber: true }), channel)).toBe(UserRole.VIP);
    expect(getUserRole(chatUser({ username: 'x', isMod: true, isSubscriber: true }), channel)).toBe(UserRole.MOD);
  });

  it('falls back to BASIC without badges', () => {
    expect(getUserRole(CHAT_USERS.viewer, channel)).toBe(UserRole.BASIC);
    expect(getUserRole(chatUser(), channel)).toBe(UserRole.BASIC);
  });
});

describe('userHasAccess', () => {
  it('asks the permission table whether the user role can use the required role', () => {
    permissions.roleHasCommandAccess.mockReturnValue(true);
    expect(userHasAccess(CHAT_USERS.mod, UserRole.VIP, channel)).toBe(true);
    expect(permissions.roleHasCommandAccess).toHaveBeenCalledWith(UserRole.MOD, UserRole.VIP);

    permissions.roleHasCommandAccess.mockReturnValue(false);
    expect(userHasAccess(CHAT_USERS.viewer, UserRole.MOD, channel)).toBe(false);
    expect(permissions.roleHasCommandAccess).toHaveBeenLastCalledWith(UserRole.BASIC, UserRole.MOD);
  });

  it('re-exports the role compatibility check and the public denial message', () => {
    expect(isCommandRoleCompatible).toBe(permissions.areCommandRolesCompatible);
    expect(ACTION_NOT_ALLOWED).toBe('You are not allowed to do that');
  });
});
