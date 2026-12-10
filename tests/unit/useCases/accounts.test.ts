import { describe, expect, it, vi } from 'vitest';
import { AccountError } from '@runge-bot/core/domain/accounts';
import type { PanelSessionRepository, TokenRepository, UserRepository } from '@runge-bot/core/domain/ports';
import { createAccountService, normalizeUsername } from '@runge-bot/core/useCases/accounts';

const setup = (result: 'updated' | 'taken' | 'missing' = 'updated') => {
  const users = {
    getProfile: vi.fn(async (userId: number) => (userId === 1 ? { username: 'user_0a1b2c3d', usernameChosen: false } : undefined)),
    setUsername: vi.fn(async () => result),
    getUserByTwitchId: vi.fn(async (twitchId: string) => (twitchId === '1001' ? { id: 1, twitchId } : undefined)),
  } as unknown as UserRepository;
  const tokens = { deleteAccountTokens: vi.fn(async () => true) } as unknown as TokenRepository;
  const panelSessions = { deleteForUser: vi.fn(async () => 2) } as unknown as PanelSessionRepository;
  return { users, tokens, panelSessions, service: createAccountService({ users, tokens, panelSessions }) };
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
