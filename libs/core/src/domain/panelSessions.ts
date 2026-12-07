/**
 * A panel login kept in storage. The session ID itself is never stored, only its hash. The account's
 * own tokens read again, from time to time, which channels it moderates.
 */
export interface StoredPanelSession {
  idHash: string;
  /** The account in the bot (the database user ID). */
  userId: number;
  /** The account's Twitch ID and login, as stored for that user. */
  twitchId: string;
  login: string;
  /** Twitch IDs of the channels the account moderated when last checked. */
  moderatedTwitchIds: string[];
  /** When those channels were read (ms since the epoch), like the other times. */
  moderationCheckedAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

export type NewPanelSession = Omit<StoredPanelSession, 'twitchId' | 'login'>;

/** The channels an account moderates, as read again for its session. */
export interface PanelModeration {
  moderatedTwitchIds: string[];
  moderationCheckedAt: number;
}
