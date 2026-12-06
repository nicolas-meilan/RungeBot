/** A stored user account with its Twitch identity. Its `id` is the database user ID. */
export type TwitchUser = {
  id: number;
  twitchId: string;
  username: string;
  twitchUsername: string;
};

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
