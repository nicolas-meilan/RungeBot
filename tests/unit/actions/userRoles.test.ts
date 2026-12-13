import { describe, expect, it } from 'vitest';
import { CHAT_USERS, chatUser } from '../../helpers/chat';

import {
  ACTION_NOT_ALLOWED,
  allowedRolesFromRequiredRole,
  areAllowedRolesCompatible,
  getUserRoles,
  normalizeAllowedRoles,
  UserRole,
  userHasAccess,
} from '@runge-bot/core/actions/userRoles';
import { createTestChannel } from '../../helpers/app';
import type { ChatUser } from '@runge-bot/core/domain/chat';

const channel = createTestChannel();
const { BASIC, SUBSCRIPTOR, VIP, MOD, BOT, BROADCASTER } = UserRole;

describe('getUserRoles', () => {
  it("recognizes the channel's broadcaster and bot by username, ignoring case", () => {
    expect(getUserRoles(chatUser({ username: 'STREAMER' }), channel)).toEqual(new Set([BASIC, BROADCASTER]));
    expect(getUserRoles(chatUser({ username: 'Botty' }), channel)).toEqual(new Set([BASIC, BOT]));
  });

  it('gives a user every role their badges show', () => {
    expect(getUserRoles(CHAT_USERS.mod, channel)).toEqual(new Set([BASIC, MOD]));
    expect(getUserRoles(CHAT_USERS.vip, channel)).toEqual(new Set([BASIC, VIP]));
    expect(getUserRoles(CHAT_USERS.subscriber, channel)).toEqual(new Set([BASIC, SUBSCRIPTOR]));
    expect(getUserRoles(chatUser({ username: 'x', isMod: true, isSubscriber: true }), channel)).toEqual(new Set([BASIC, MOD, SUBSCRIPTOR]));
    expect(getUserRoles(chatUser({ username: 'other', isBroadcaster: true }), channel).has(BROADCASTER)).toBe(true);
  });

  it('gives the bot the roles it has in the channel too', () => {
    expect(getUserRoles(chatUser({ username: 'botty', isMod: true }), channel)).toEqual(new Set([BASIC, BOT, MOD]));
  });

  it('leaves a user without badges with BASIC only', () => {
    expect(getUserRoles(CHAT_USERS.viewer, channel)).toEqual(new Set([BASIC]));
  });
});

describe('userHasAccess', () => {
  const viewer = chatUser({ username: 'viewer' });
  const sub = chatUser({ username: 'sub', isSubscriber: true });
  const vip = chatUser({ username: 'vip', isVip: true });
  const vipSub = chatUser({ username: 'vipsub', isVip: true, isSubscriber: true });
  const mod = chatUser({ username: 'mod', isMod: true });
  const modSub = chatUser({ username: 'modsub', isMod: true, isSubscriber: true });
  const modVip = chatUser({ username: 'modvip', isMod: true, isVip: true });
  const bot = chatUser({ username: 'botty' });
  const botMod = chatUser({ username: 'botty', isMod: true });
  const broadcaster = chatUser({ username: 'streamer' });

  // Rows: users. Columns: what the command checks. Each role stands on its own; the broadcaster always passes.
  const table: Array<[string, ChatUser, Record<string, boolean>]> = [
    ['a viewer', viewer, { everyone: true, sub: false, vip: false, mod: false, subMod: false, bot: false, none: false }],
    ['a subscriber', sub, { everyone: true, sub: true, vip: false, mod: false, subMod: true, bot: false, none: false }],
    ['a VIP', vip, { everyone: true, sub: false, vip: true, mod: false, subMod: false, bot: false, none: false }],
    ['a subscribed VIP', vipSub, { everyone: true, sub: true, vip: true, mod: false, subMod: true, bot: false, none: false }],
    ['a moderator', mod, { everyone: true, sub: false, vip: false, mod: true, subMod: true, bot: false, none: false }],
    ['a subscribed moderator', modSub, { everyone: true, sub: true, vip: false, mod: true, subMod: true, bot: false, none: false }],
    ['a moderator who is a VIP', modVip, { everyone: true, sub: false, vip: true, mod: true, subMod: true, bot: false, none: false }],
    ['the bot', bot, { everyone: true, sub: false, vip: false, mod: false, subMod: false, bot: true, none: false }],
    ['the bot as a moderator', botMod, { everyone: true, sub: false, vip: false, mod: true, subMod: true, bot: true, none: false }],
    ['the broadcaster', broadcaster, { everyone: true, sub: true, vip: true, mod: true, subMod: true, bot: true, none: true }],
  ];
  const columns: Record<string, UserRole[]> = {
    everyone: [BASIC], sub: [SUBSCRIPTOR], vip: [VIP], mod: [MOD], subMod: [SUBSCRIPTOR, MOD], bot: [BOT], none: [],
  };

  it.each(table)('lets %s in only where one of their roles is checked', (_name, user, expected) => {
    for (const [column, roles] of Object.entries(columns)) {
      expect({ column, access: userHasAccess(user, roles, channel) }).toEqual({ column, access: expected[column] });
    }
  });

  it('exports the public denial message', () => {
    expect(ACTION_NOT_ALLOWED).toBe('You are not allowed to do that');
  });
});

describe('normalizeAllowedRoles', () => {
  it('orders the roles, drops repeats and the broadcaster, and keeps BASIC alone', () => {
    expect(normalizeAllowedRoles([MOD, SUBSCRIPTOR, MOD, BROADCASTER])).toEqual([SUBSCRIPTOR, MOD]);
    expect(normalizeAllowedRoles([VIP, BASIC])).toEqual([BASIC]);
    expect(normalizeAllowedRoles([BROADCASTER])).toEqual([]);
  });
});

describe('allowedRolesFromRequiredRole', () => {
  it('lets in the same people a required role and the ones above it did', () => {
    expect(allowedRolesFromRequiredRole(BASIC)).toEqual([BASIC]);
    expect(allowedRolesFromRequiredRole(SUBSCRIPTOR)).toEqual([SUBSCRIPTOR, VIP, MOD, BOT]);
    expect(allowedRolesFromRequiredRole(VIP)).toEqual([VIP, MOD, BOT]);
    expect(allowedRolesFromRequiredRole(MOD)).toEqual([MOD, BOT]);
    expect(allowedRolesFromRequiredRole(BOT)).toEqual([BOT]);
    expect(allowedRolesFromRequiredRole(BROADCASTER)).toEqual([]);
  });
});

describe('areAllowedRolesCompatible', () => {
  it('requires everyone let into the caller to be let into the command it calls', () => {
    expect(areAllowedRolesCompatible([SUBSCRIPTOR], [SUBSCRIPTOR, MOD])).toBe(true);
    expect(areAllowedRolesCompatible([SUBSCRIPTOR, MOD], [SUBSCRIPTOR])).toBe(false);
    expect(areAllowedRolesCompatible([MOD], [VIP])).toBe(false);
    expect(areAllowedRolesCompatible([BASIC], [MOD])).toBe(false);
    expect(areAllowedRolesCompatible([MOD], [BASIC])).toBe(true);
    expect(areAllowedRolesCompatible([], [MOD])).toBe(true);
  });
});
