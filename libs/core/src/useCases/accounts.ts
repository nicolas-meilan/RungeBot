import { AccountError, type AccountProfile } from '../domain/accounts';
import type { PanelSessionRepository, TelemetryRepository, TokenRepository, UserRepository } from '../domain/ports';
import type { AccountConsent } from '../domain/telemetry';

/** A version of the terms: the date of their last change (YYYY-MM-DD). */
const TERMS_VERSION_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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
  /**
   * Disconnects the account from the bot: deletes its Twitch tokens and its panel sessions. Its channels
   * (and those it is the bot of) stop until it logs in again; their data stays.
   */
  disconnect: (twitchId: string) => Promise<void>;
  /** Whether the account accepted the terms (which version) and shares its statistics. */
  getConsent: (userId: number) => Promise<AccountConsent>;
  /** Accepts the terms of `version` and sets the statistics switch shown with them. */
  acceptTerms: (userId: number, version: string, shareStats: boolean) => Promise<AccountConsent>;
  /** Turns the account's statistics on or off. */
  setShareStats: (userId: number, shareStats: boolean) => Promise<AccountConsent>;
}

export const createAccountService = ({ users, tokens, panelSessions, telemetry }: {
  users: UserRepository;
  tokens: TokenRepository;
  panelSessions: PanelSessionRepository;
  telemetry: TelemetryRepository;
}): AccountService => {
  const getConsent = async (userId: number): Promise<AccountConsent> => {
    const consent = await telemetry.getAccountConsent(userId);
    if (!consent) throw new AccountError('This account does not exist.');
    return consent;
  };
  const setConsent = async (userId: number, changes: { termsAcceptedVersion?: string; shareStats?: boolean }) => {
    if (!await telemetry.setAccountConsent(userId, changes)) throw new AccountError('This account does not exist.');
    return getConsent(userId);
  };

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
    disconnect: async (twitchId) => {
      const user = await users.getUserByTwitchId(twitchId);
      if (!user) throw new AccountError('This account does not exist.');
      await tokens.deleteAccountTokens(twitchId);
      await panelSessions.deleteForUser(user.id);
    },
    getConsent,
    acceptTerms: async (userId, version, shareStats) => {
      if (!TERMS_VERSION_PATTERN.test(version)) throw new AccountError('The version of the terms is not valid.');
      return setConsent(userId, { termsAcceptedVersion: version, shareStats });
    },
    setShareStats: (userId, shareStats) => setConsent(userId, { shareStats }),
  };
};
