import { createHash, randomBytes } from 'crypto';
import type { IncomingMessage } from 'http';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import type { PanelModeration, StoredPanelSession } from '@twitch-bot/core/domain/panelSessions';
import type { PanelSessionRepository } from '@twitch-bot/core/domain/ports';
import logger from '@twitch-bot/core/utils/logger';
import type { PanelGrant, PanelIdentity } from '@twitch-bot/twitch/panelLogin';
import { readCookie } from './requests';

/** The cookie that holds the panel session ID. */
export const PANEL_SESSION_COOKIE = 'twitch_bot_session';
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

/** Renews a panel login (refreshPanelGrant): undefined when Twitch ended it. */
export type RefreshPanelGrant = (refreshToken: string, twitchId: string) => Promise<PanelGrant | undefined>;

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
 * PANEL_SESSION_TTL_MS) and while Twitch accepts the refresh token of its login, which renews the
 * moderated channels every PANEL_MODERATION_REFRESH_MS: when the account revokes the app, the
 * session ends.
 */
export class PanelSessions {
  /** One renewal at a time per session: a refresh token is never used twice at once. */
  private readonly refreshing = new Map<string, Promise<PanelModeration | 'ended' | undefined>>();
  private readonly retryAt = new Map<string, number>();

  constructor(
    private readonly repository: PanelSessionRepository,
    private readonly refreshGrant: RefreshPanelGrant,
    private readonly now: () => number = Date.now,
  ) {}

  async create(identity: PanelIdentity, userId: number, refreshToken: string): Promise<PanelSession> {
    await this.purgeExpired();
    const id = randomBytes(32).toString('base64url');
    const now = this.now();
    const expiresAt = now + PANEL_SESSION_TTL_MS;
    await this.repository.create({
      idHash: hashId(id),
      userId,
      refreshToken,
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
    if (!stored) return undefined;
    const now = this.now();
    if (stored.expiresAt <= now) {
      await this.repository.delete(idHash);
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

  /** The renewed moderation, 'ended' when Twitch ended the login, or undefined when it could not answer. */
  private async renewNow(stored: StoredPanelSession): Promise<PanelModeration | 'ended' | undefined> {
    try {
      const grant = await this.refreshGrant(stored.refreshToken, stored.twitchId);
      if (!grant) {
        await this.repository.delete(stored.idHash);
        this.retryAt.delete(stored.idHash);
        logger.info(`Twitch ended the panel login of ${stored.login}: its session closed.`);
        return 'ended';
      }
      const moderation = { ...grant, moderationCheckedAt: this.now() };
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
