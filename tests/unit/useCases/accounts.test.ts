import { describe, expect, it, vi } from 'vitest';
import { AccountError } from '@runge-bot/core/domain/accounts';
import type { PanelSessionRepository, TelemetryRepository, TokenRepository, UserRepository } from '@runge-bot/core/domain/ports';
import { createAccountService, normalizeUsername } from '@runge-bot/core/useCases/accounts';

const setup = (result: 'updated' | 'taken' | 'missing' = 'updated') => {
  const users = {
    getProfile: vi.fn(async (userId: number) => (userId === 1 ? { username: 'user_0a1b2c3d', usernameChosen: false } : undefined)),
    setUsername: vi.fn(async () => result),
    getUserByTwitchId: vi.fn(async (twitchId: string) => (twitchId === '1001' ? { id: 1, twitchId } : undefined)),
  } as unknown as UserRepository;
  const tokens = { deleteAccountTokens: vi.fn(async () => true) } as unknown as TokenRepository;
  const panelSessions = { deleteForUser: vi.fn(async () => 2) } as unknown as PanelSessionRepository;
  const consent = { termsAcceptedVersion: null as string | null, shareStats: true, telemetryId: 'random-id' };
  const telemetry = {
    getAccountConsent: vi.fn(async (userId: number) => (userId === 1 ? { ...consent } : undefined)),
    setAccountConsent: vi.fn(async (userId: number, changes: { termsAcceptedVersion?: string; shareStats?: boolean }) => {
      if (userId !== 1) return false;
      Object.assign(consent, changes);
      return true;
    }),
  } as unknown as TelemetryRepository;
  return { users, tokens, panelSessions, telemetry, service: createAccountService({ users, tokens, panelSessions, telemetry }) };
};

describe('normalizeUsername', () => {
  it('trims and lowercases a valid username', () => {
    expect(normalizeUsername('  Mi_Nombre_99 ')).toBe('mi_nombre_99');
  });

  it('rejects names that are too short, too long, or have other characters', () => {
    for (const raw of ['ab', 'a'.repeat(26), 'con espacio', 'acentuá', '@arroba', '']) {
      expect(() => normalizeUsername(raw)).toThrow(AccountError);
    }
  });
});

describe('AccountService', () => {
  it('returns the profile of an account', async () => {
    await expect(setup().service.getProfile(1)).resolves.toEqual({ username: 'user_0a1b2c3d', usernameChosen: false });
    await expect(setup().service.getProfile(2)).rejects.toThrow('This account does not exist.');
  });

  it('stores the normalized username and marks it as chosen', async () => {
    const { users, service } = setup();
    await expect(service.setUsername(1, ' Nico ')).resolves.toEqual({ username: 'nico', usernameChosen: true });
    expect(users.setUsername).toHaveBeenCalledWith(1, 'nico');
  });

  it('says when the username is taken or the account is gone', async () => {
    await expect(setup('taken').service.setUsername(1, 'nico')).rejects.toThrow('The username nico is taken.');
    await expect(setup('missing').service.setUsername(1, 'nico')).rejects.toThrow('This account does not exist.');
  });

  it('disconnects an account: its tokens and every panel session go', async () => {
    const { tokens, panelSessions, service } = setup();
    await service.disconnect('1001');
    expect(tokens.deleteAccountTokens).toHaveBeenCalledWith('1001');
    expect(panelSessions.deleteForUser).toHaveBeenCalledWith(1);
    await expect(service.disconnect('9999')).rejects.toThrow('This account does not exist.');
  });

  it('does not store an invalid username', async () => {
    const { users, service } = setup();
    await expect(service.setUsername(1, 'no')).rejects.toThrow(AccountError);
    expect(users.setUsername).not.toHaveBeenCalled();
  });
});

describe('AccountService consent', () => {
  it('accepts a version of the terms with the statistics switch, and changes the switch alone', async () => {
    const { service } = setup();
    await expect(service.getConsent(1)).resolves.toEqual({ termsAcceptedVersion: null, shareStats: true, telemetryId: 'random-id' });
    await expect(service.acceptTerms(1, '2026-12-11', false)).resolves.toMatchObject({ termsAcceptedVersion: '2026-12-11', shareStats: false });
    await expect(service.setShareStats(1, true)).resolves.toMatchObject({ termsAcceptedVersion: '2026-12-11', shareStats: true });
  });

  it('rejects a version that is not a date, and accounts that do not exist', async () => {
    const { service, telemetry } = setup();
    for (const version of ['', 'latest', '2026-12-11T00:00', '26-12-11']) {
      await expect(service.acceptTerms(1, version, true)).rejects.toThrow(AccountError);
    }
    expect(telemetry.setAccountConsent).not.toHaveBeenCalled();
    await expect(service.acceptTerms(2, '2026-12-11', true)).rejects.toThrow('This account does not exist.');
    await expect(service.setShareStats(2, false)).rejects.toThrow('This account does not exist.');
    await expect(service.getConsent(2)).rejects.toThrow('This account does not exist.');
  });
});
