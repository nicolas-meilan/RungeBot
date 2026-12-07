import { AccountError, type AccountProfile } from '../domain/accounts';
import type { UserRepository } from '../domain/ports';

/** A username in the bot: 3 to 25 lowercase letters, digits, or underscores. */
const USERNAME_PATTERN = /^[a-z0-9_]{3,25}$/;

/** The username as it is stored (trimmed, lowercase); throws AccountError when it is not valid. */
export const normalizeUsername = (raw: string): string => {
  const username = raw.trim().toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    throw new AccountError('The username must have 3 to 25 letters, numbers, or underscores.');
  }
  return username;
};

/** The account of a person in the bot: its name, which they choose after their first login. */
export interface AccountService {
  getPublicId: (userId: number) => Promise<string>;
  getProfile: (userId: number) => Promise<AccountProfile>;
  /** Changes the username (any name not taken) and marks it as chosen. */
  setUsername: (userId: number, rawUsername: string) => Promise<AccountProfile>;
}

export const createAccountService = ({ users }: { users: UserRepository }): AccountService => {
  const getProfile = async (userId: number): Promise<AccountProfile> => {
    const profile = await users.getProfile(userId);
    if (!profile) throw new AccountError('This account does not exist.');
    return profile;
  };

  return {
    getPublicId: async (userId) => {
      const publicId = await users.getPublicId(userId);
      if (!publicId) throw new AccountError('This account does not exist.');
      return publicId;
    },
    getProfile,
    setUsername: async (userId, rawUsername) => {
      const username = normalizeUsername(rawUsername);
      const result = await users.setUsername(userId, username);
      if (result === 'taken') throw new AccountError(`The username ${username} is taken.`);
      if (result === 'missing') throw new AccountError('This account does not exist.');
      return { username, usernameChosen: true };
    },
  };
};
