import { createHash, randomBytes } from 'crypto';
import type { IncomingMessage } from 'http';
import { getAppConfig } from '@runge-bot/config/appConfig';
import type { PanelModeration, StoredPanelSession } from '@runge-bot/core/domain/panelSessions';
import type { PanelSessionRepository } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import type { TwitchAccount } from '@runge-bot/core/domain/channel';
import type { PanelIdentity } from '@runge-bot/twitch/panelLogin';
import { readCookie } from './requests';

/** The cookie that holds the panel session ID. */
export const PANEL_SESSION_COOKIE = 'runge_bot_session';
/**
 * How long a session lasts without being used. Browsers keep a cookie at most 400 days, so the
 * server's expiration matches the cookie's, and both move forward while the panel is used.
 */
export const PANEL_SESSION_TTL_MS = 400 * 24 * 60 * 60 * 1000;
/** A session in use moves its expiration (and sends its cookie again) at most this often. */
export const PANEL_SESSION_RENEW_MS = 24 * 60 * 60 * 1000;
/** How often a session reads again, through Twitch, which channels its account moderates. */
export const PANEL_MODERATION_REFRESH_MS = 60 * 60 * 1000;
/** After Twitch failed to answer, how long a session waits before trying again. */
const PANEL_MODERATION_RETRY_MS = 60 * 1000;

/** Someone logged in to the panel. The channels they moderate are read at login and every hour. */
export interface PanelSession extends PanelIdentity {
  id: string;
  /** Their account in the bot (the database user ID). */
  userId: number;
  expiresAt: number;
  /** The expiration moved in this request: send the cookie again. */
  renewed?: boolean;
}

/**
 * Reads again the channels an account moderates, with its stored tokens (readModeratedChannels):
 * undefined when the account can no longer use the panel.
 */
export type ReadModeratedChannels = (account: TwitchAccount) => Promise<string[] | undefined>;

const hashId = (id: string): string => createHash('sha256').update(id).digest('base64url');

const toSession = (id: string, stored: StoredPanelSession, renewed: boolean): PanelSession => ({
  id,
  userId: stored.userId,
  twitchId: stored.twitchId,
  login: stored.login,
  moderatedTwitchIds: stored.moderatedTwitchIds,
  expiresAt: stored.expiresAt,
  ...(renewed ? { renewed } : {}),
});

/**
 * The panel sessions, stored in the database so a restart keeps them. A random ID in an HttpOnly,
 * SameSite=Strict cookie (only its hash is stored). A session lasts while it is used (within
 * PANEL_SESSION_TTL_MS) and while the account's stored tokens work: every PANEL_MODERATION_REFRESH_MS
 * they read again the channels it moderates, and when the account revoked the app (or lost its
 * tokens) the session ends.
 */
export class PanelSessions {
  /** One renewal at a time per session. */
  private readonly refreshing = new Map<string, Promise<PanelModeration | 'ended' | undefined>>();
  private readonly retryAt = new Map<string, number>();

  constructor(
    private readonly repository: PanelSessionRepository,
    private readonly readModeratedChannels: ReadModeratedChannels,
    private readonly now: () => number = Date.now,
  ) {}

  async create(identity: PanelIdentity, userId: number): Promise<PanelSession> {
    await this.purgeExpired();
    const id = randomBytes(32).toString('base64url');
    const now = this.now();
    const expiresAt = now + PANEL_SESSION_TTL_MS;
    await this.repository.create({
      idHash: hashId(id),
      userId,
      moderatedTwitchIds: identity.moderatedTwitchIds,
      moderationCheckedAt: now,
      lastSeenAt: now,
      expiresAt,
    });
    return { ...identity, id, userId, expiresAt };
  }

  /** The session of the request's cookie, unless it ended or expired. */
  async fromRequest(request: IncomingMessage): Promise<PanelSession | undefined> {
    const id = readCookie(request, PANEL_SESSION_COOKIE);
    return id ? this.get(id) : undefined;
  }

  /**
   * A session by its ID, unless it ended or expired. It reads the moderated channels again when they
   * are old, and moves the expiration of a session in use (`renewed`).
   */
  async get(id: string): Promise<PanelSession | undefined> {
    const idHash = hashId(id);
    let stored = await this.repository.find(idHash);
    if (!stored) {
      logger.info('A panel session cookie matched no session (it was logged out or replaced): the panel asks to log in again.');
      return undefined;
    }
    const now = this.now();
    if (stored.expiresAt <= now) {
      await this.repository.delete(idHash);
      logger.info(`The panel session of ${stored.login} expired.`);
      return undefined;
    }
    if (now - stored.moderationCheckedAt >= PANEL_MODERATION_REFRESH_MS && (this.retryAt.get(idHash) ?? 0) <= now) {
      const moderation = await this.renew(stored);
      if (moderation === 'ended') return undefined;
      if (moderation) stored = { ...stored, ...moderation };
    }
    if (now - stored.lastSeenAt < PANEL_SESSION_RENEW_MS) return toSession(id, stored, false);
    const expiresAt = now + PANEL_SESSION_TTL_MS;
    await this.repository.touch(idHash, now, expiresAt);
    return toSession(id, { ...stored, lastSeenAt: now, expiresAt }, true);
  }

  async delete(id: string): Promise<void> {
    const idHash = hashId(id);
    this.retryAt.delete(idHash);
    await this.repository.delete(idHash);
  }

  /**
   * The Set-Cookie header of a session just created or renewed (both expire PANEL_SESSION_TTL_MS from
   * now); without one, the header that deletes the cookie.
   */
  cookie(session?: PanelSession): string {
    // Secure only when the server is reached over HTTPS (its login redirect says so).
    const secure = getAppConfig().twitch.loginRedirectUri.startsWith('https:') ? '; Secure' : '';
    const value = session ? session.id : '';
    const maxAge = session ? Math.floor(PANEL_SESSION_TTL_MS / 1000) : 0;
    return `${PANEL_SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
  }

  private renew(stored: StoredPanelSession): Promise<PanelModeration | 'ended' | undefined> {
    const pending = this.refreshing.get(stored.idHash);
    if (pending) return pending;
    const renewal = this.renewNow(stored).finally(() => this.refreshing.delete(stored.idHash));
    this.refreshing.set(stored.idHash, renewal);
    return renewal;
  }

  /** The renewed moderation, 'ended' when the account can no longer use the panel, or undefined when Twitch could not answer. */
  private async renewNow(stored: StoredPanelSession): Promise<PanelModeration | 'ended' | undefined> {
    try {
      const moderatedTwitchIds = await this.readModeratedChannels({ twitchId: stored.twitchId, twitchUsername: stored.login });
      if (!moderatedTwitchIds) {
        await this.repository.delete(stored.idHash);
        this.retryAt.delete(stored.idHash);
        logger.info(`The Twitch tokens of ${stored.login} no longer work: its panel session closed.`);
        return 'ended';
      }
      const moderation = { moderatedTwitchIds, moderationCheckedAt: this.now() };
      await this.repository.updateModeration(stored.idHash, moderation);
      this.retryAt.delete(stored.idHash);
      return moderation;
    } catch (error) {
      // The session keeps the channels it had until Twitch answers.
      this.retryAt.set(stored.idHash, this.now() + PANEL_MODERATION_RETRY_MS);
      logger.warn(`Could not read again the channels ${stored.login} moderates: ${error instanceof Error ? error.message : error}`);
      return undefined;
    }
  }

  private async purgeExpired(): Promise<void> {
    const now = this.now();
    await this.repository.deleteExpired(now);
    for (const [idHash, at] of this.retryAt) if (at <= now) this.retryAt.delete(idHash);
  }
}
