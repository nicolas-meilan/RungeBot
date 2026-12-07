/**
 * A stored user account with its Twitch identity. Its `id` is the database user ID. `username` is the
 * name in the bot (the person chooses it; new accounts get a generic one); `twitchUsername` is the
 * Twitch login, written each time a token is validated.
 */
export type TwitchUser = {
  id: number;
  publicId: string;
  twitchId: string;
  username: string;
  twitchUsername: string;
};

/** The name of an account in the bot and whether the person chose it (false: still the generic one). */
export type AccountProfile = {
  username: string;
  usernameChosen: boolean;
};

/** What a person can change in their account; the message is for them. */
export class AccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountError';
  }
}

/** The result of changing a username: `taken` when another account has it. */
export type SetUsernameResult = 'updated' | 'taken' | 'missing';

/** OAuth tokens of one account. */
export type Tokens = {
  access_token: string;
  refresh_token: string;
};

/** The identity Twitch returns when it validates a token. */
export type TwitchIdentity = {
  user_id: string;
  login: string;
};

/** A channel the bot can run: its broadcaster and its bot, both with stored tokens. */
export interface ReadyChannel {
  broadcaster: TwitchUser;
  bot: TwitchUser;
}
