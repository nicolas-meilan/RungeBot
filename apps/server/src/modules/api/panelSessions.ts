import { randomBytes } from 'crypto';
import type { IncomingMessage } from 'http';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import type { PanelIdentity } from '@twitch-bot/twitch/panelLogin';
import { readCookie } from './requests';

/** The cookie that holds the panel session ID. */
export const PANEL_SESSION_COOKIE = 'twitch_bot_session';
export const PANEL_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** Someone logged in to the panel. The channels they moderate are read once, at login. */
export interface PanelSession extends PanelIdentity {
  id: string;
  /** Their account in the bot (the database user ID). */
  userId: number;
  expiresAt: number;
}

/**
 * The panel sessions of this process, in memory: a restart logs everyone out. A random ID in an
 * HttpOnly, SameSite=Strict cookie, valid for PANEL_SESSION_TTL_MS.
 */
export class PanelSessions {
  private readonly sessions = new Map<string, PanelSession>();

  constructor(private readonly now: () => number = Date.now) {}

  create(identity: PanelIdentity, userId: number): PanelSession {
    this.purgeExpired();
    const session = {
      ...identity, userId, id: randomBytes(32).toString('base64url'), expiresAt: this.now() + PANEL_SESSION_TTL_MS,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  /** The session of the request's cookie, unless it expired. */
  fromRequest(request: IncomingMessage): PanelSession | undefined {
    const id = readCookie(request, PANEL_SESSION_COOKIE);
    return id ? this.get(id) : undefined;
  }

  /** A session by its ID, unless it ended or expired. */
  get(id: string): PanelSession | undefined {
    const session = this.sessions.get(id);
    if (!session) return undefined;
    if (session.expiresAt <= this.now()) {
      this.sessions.delete(id);
      return undefined;
    }
    return session;
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }

  /** The Set-Cookie header of a session; without one, the header that deletes the cookie. */
  cookie(session?: PanelSession): string {
    // Secure only when the server is reached over HTTPS (its login redirect says so).
    const secure = getAppConfig().twitch.loginRedirectUri.startsWith('https:') ? '; Secure' : '';
    const value = session ? session.id : '';
    const maxAge = session ? Math.floor(PANEL_SESSION_TTL_MS / 1000) : 0;
    return `${PANEL_SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [id, session] of this.sessions) if (session.expiresAt <= now) this.sessions.delete(id);
  }
}
