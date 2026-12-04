import { describe, expect, it, vi } from 'vitest';
import { TAGS } from '../../helpers/chat';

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
    expect(getUserRole({ username: 'STREAMER' })).toBe(UserRole.BROADCASTER);
    expect(getUserRole({ username: 'Botty' })).toBe(UserRole.BOT);
  });

  it('uses the badges for everyone else', () => {
    expect(getUserRole(TAGS.mod)).toBe(UserRole.MOD);
    expect(getUserRole(TAGS.vip)).toBe(UserRole.VIP);
    expect(getUserRole(TAGS.subscriber)).toBe(UserRole.SUBSCRIPTOR);
    expect(getUserRole({ username: 'other', badges: { broadcaster: '1' } })).toBe(UserRole.BROADCASTER);
  });

  it('gives VIP, moderator, and broadcaster badges priority over the subscriber badge', () => {
    expect(getUserRole({ username: 'x', badges: { vip: '1', subscriber: '1' } })).toBe(UserRole.VIP);
    expect(getUserRole({ username: 'x', badges: { moderator: '1', subscriber: '1' } })).toBe(UserRole.MOD);
  });

  it('falls back to BASIC without badges or with unrelated badges', () => {
    expect(getUserRole(TAGS.viewer)).toBe(UserRole.BASIC);
    expect(getUserRole({ username: 'x', badges: { premium: '1' } })).toBe(UserRole.BASIC);
    expect(getUserRole({})).toBe(UserRole.BASIC);
  });
});

describe('userHasAccess', () => {
  it('asks the permission table whether the user role can use the required role', () => {
    permissions.roleHasCommandAccess.mockReturnValue(true);
    expect(userHasAccess(TAGS.mod, UserRole.VIP)).toBe(true);
    expect(permissions.roleHasCommandAccess).toHaveBeenCalledWith(UserRole.MOD, UserRole.VIP);

    permissions.roleHasCommandAccess.mockReturnValue(false);
    expect(userHasAccess(TAGS.viewer, UserRole.MOD)).toBe(false);
    expect(permissions.roleHasCommandAccess).toHaveBeenLastCalledWith(UserRole.BASIC, UserRole.MOD);
  });

  it('re-exports the role compatibility check and the public denial message', () => {
    expect(isCommandRoleCompatible).toBe(permissions.areCommandRolesCompatible);
    expect(ACTION_NOT_ALLOWED).toBe('You are not allowed to do that');
  });
});
