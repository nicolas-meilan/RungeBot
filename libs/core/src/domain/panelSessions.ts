/**
 * A panel login kept in storage. The session ID itself is never stored, only its hash. The refresh
 * token of the panel login reads again, from time to time, which channels the account moderates.
 */
export interface StoredPanelSession {
  idHash: string;
  /** The account in the bot (the database user ID). */
  userId: number;
  /** The account's Twitch ID and login, as stored for that user. */
  twitchId: string;
  login: string;
  refreshToken: string;
  /** Twitch IDs of the channels the account moderated when last checked. */
  moderatedTwitchIds: string[];
  /** When those channels were read (ms since the epoch), like the other times. */
  moderationCheckedAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

export type NewPanelSession = Omit<StoredPanelSession, 'twitchId' | 'login'>;

/** What a renewed panel login brings: Twitch may hand back another refresh token. */
export interface PanelModeration {
  refreshToken: string;
  moderatedTwitchIds: string[];
  moderationCheckedAt: number;
}
