import { randomBytes } from 'crypto';
import axios from 'axios';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import { BASE_URL } from '@twitch-bot/core/configuration/constants';
import logger from '@twitch-bot/core/utils/logger';
import type { Tokens } from '@twitch-bot/core/domain/accounts';
import {
  buildLoginUrl, fetchTokens, isRejectedRefresh, missingScopes, refreshAccessToken, validateAccessToken,
} from './auth';
import { LOGIN_TTL_MS, LoginError } from './loginFlow';

/** The panel login only reads which channels the account moderates. */
export const PANEL_SCOPES = ['user:read:moderated_channels'];

const MODERATED_CHANNELS_PAGE_SIZE = 100;
/** Stops paging a broken cursor: nobody moderates this many channels. */
const MAX_MODERATED_CHANNEL_PAGES = 50;

/** Who logged in to the panel and the Twitch IDs of the channels they moderate, read at login. */
export interface PanelIdentity {
  twitchId: string;
  login: string;
  moderatedTwitchIds: string[];
}

export interface PanelLoginResult {
  identity: PanelIdentity;
  /** Kept by the session to read the moderated channels again (refreshPanelGrant). */
  refreshToken: string;
  /** The path of this server the browser goes back to. */
  returnTo?: string;
}

/** Twitch IDs of the channels an account moderates (GET /helix/moderation/channels, every page). */
export const fetchModeratedChannelIds = async (accessToken: string, twitchId: string): Promise<string[]> => {
  const ids: string[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_MODERATED_CHANNEL_PAGES; page++) {
    const params = new URLSearchParams({ user_id: twitchId, first: String(MODERATED_CHANNELS_PAGE_SIZE) });
    if (after) params.set('after', after);
    const response = await axios.get<{ data: { broadcaster_id: string }[]; pagination?: { cursor?: string } }>(
      `${BASE_URL}/helix/moderation/channels?${params.toString()}`,
      { headers: { 'Client-ID': getAppConfig().twitch.clientId, Authorization: `Bearer ${accessToken}` } },
    );
    ids.push(...response.data.data.map(({ broadcaster_id: id }) => id));
    after = response.data.pagination?.cursor;
    if (!after) break;
  }
  return ids;
};

/** A renewed panel login: the refresh token to keep and the channels the account moderates now. */
export interface PanelGrant {
  refreshToken: string;
  moderatedTwitchIds: string[];
}

/**
 * Renews a panel login with its refresh token and reads again which channels the account moderates.
 * Undefined when the login ended: Twitch rejects the refresh token, or the token is for another
 * account or lost its scope. Throws on other errors (Twitch unreachable), which end nothing.
 */
export const refreshPanelGrant = async (refreshToken: string, twitchId: string): Promise<PanelGrant | undefined> => {
  let tokens: Tokens;
  try {
    tokens = await refreshAccessToken(refreshToken);
  } catch (error) {
    if (isRejectedRefresh(error)) return undefined;
    throw error;
  }
  const identity = await validateAccessToken(tokens.access_token);
  if (!identity) throw new Error('Twitch did not validate the renewed panel token.');
  if (identity.user_id !== twitchId || missingScopes(identity, PANEL_SCOPES).length) return undefined;
  return {
    refreshToken: tokens.refresh_token,
    moderatedTwitchIds: await fetchModeratedChannelIds(tokens.access_token, twitchId),
  };
};

/** A path of this server, never another site: `/x`, not `//x` or `https://x`. */
export const isLocalPath = (value: unknown): value is string => (
  typeof value === 'string' && /^\/(?![/\\])\S*$/.test(value) && value.length <= 500
);

interface PendingPanelLogin {
  returnTo?: string;
  expiresAt: number;
}

/**
 * The panel logins of one process: any Twitch account may log in; what it may manage depends on the
 * channels it owns or moderates. It shares the login callback with the LoginFlow: its `state` says
 * which of them a redirect is for. The access token is only used at login; the session keeps the
 * refresh token (refreshPanelGrant).
 */
export class PanelLoginFlow {
  private readonly pending = new Map<string, PendingPanelLogin>();

  constructor(private readonly now: () => number = Date.now) {}

  /** The Twitch page of a new panel login. */
  begin(returnTo?: string): { id: string; url: string } {
    this.purgeExpired();
    const id = randomBytes(32).toString('base64url');
    this.pending.set(id, { returnTo: isLocalPath(returnTo) ? returnTo : undefined, expiresAt: this.now() + LOGIN_TTL_MS });
    return { id, url: buildLoginUrl(PANEL_SCOPES, id, { forceVerify: false }) };
  }

  /** Whether a redirect with this state belongs to a panel login. */
  owns(state: string | undefined): boolean {
    this.purgeExpired();
    return !!state && this.pending.has(state);
  }

  /** Completes the panel login of `state` with the code Twitch sent. Single use. */
  async complete(state: string | undefined, code: string | undefined): Promise<PanelLoginResult> {
    const login = this.take(state);
    if (!code) throw new LoginError('Twitch did not send a login code.');
    const tokens = await fetchTokens(code, 'the panel', PANEL_SCOPES);
    const identity = await validateAccessToken(tokens.access_token);
    if (!identity) throw new LoginError('The panel login could not be validated.');
    const missing = missingScopes(identity, PANEL_SCOPES);
    if (missing.length) throw new LoginError(`The panel login did not grant: ${missing.join(', ')}.`);
    let moderatedTwitchIds: string[];
    try {
      moderatedTwitchIds = await fetchModeratedChannelIds(tokens.access_token, identity.user_id);
    } catch {
      logger.error(`Could not read the channels ${identity.login} moderates.`);
      throw new LoginError('Twitch did not say which channels you moderate. Try again.');
    }
    logger.info(`${identity.login} logged in to the panel.`);
    return {
      identity: { twitchId: identity.user_id, login: identity.login, moderatedTwitchIds },
      refreshToken: tokens.refresh_token,
      returnTo: login.returnTo,
    };
  }

  /** Ends a panel login that Twitch redirected back with an error. */
  fail(state: string | undefined, reason: string): LoginError {
    this.take(state);
    return new LoginError(`Twitch did not authorize the panel login: ${reason}.`);
  }

  private take(state: string | undefined): PendingPanelLogin {
    this.purgeExpired();
    const login = state ? this.pending.get(state) : undefined;
    if (!login) throw new LoginError('This login is unknown or expired. Start it again.');
    this.pending.delete(state!);
    return login;
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [id, login] of this.pending) if (login.expiresAt <= now) this.pending.delete(id);
  }
}
