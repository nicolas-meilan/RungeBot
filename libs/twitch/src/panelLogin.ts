import { randomBytes } from 'crypto';
import axios from 'axios';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { BASE_URL } from '@runge-bot/core/configuration/constants';
import logger from '@runge-bot/core/utils/logger';
import type { Tokens } from '@runge-bot/core/domain/accounts';
import type { TwitchAccount } from '@runge-bot/core/domain/channel';
import {
  type AccountTokenStore, buildLoginUrl, createCodeVerifier, fetchTokens, getPanelLoginRequestScopes, missingScopes, MODERATED_CHANNELS_SCOPE,
  validateAccessToken, type ValidIdentity,
} from './auth';
import { LOGIN_TTL_MS, LoginError, UNKNOWN_LOGIN_MESSAGE } from './loginFlow';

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
  /** The tokens of the login, and what Twitch says they grant: the caller stores them as the account's. */
  tokens: Tokens;
  tokenIdentity: ValidIdentity;
  /** The scopes this login asked for (the broadcaster's and the bot's, or every role's in the extended one). */
  scopes: string[];
  /** Whether this was the extended login, which already asked for the scopes of every role. */
  extended: boolean;
  /** The path of this server the browser goes back to. */
  returnTo?: string;
}

export interface BeginPanelLoginOptions {
  /** The scopes to ask for. Default: the broadcaster's and the bot's (getPanelLoginRequestScopes). */
  scopes?: string[];
  /** A second login for an account with more roles, which asks for all of their scopes. */
  extended?: boolean;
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

/**
 * The channels an account moderates, read with its stored tokens (the AccountTokenStore owns their
 * refresh). Undefined when the account can no longer use the panel: it has no usable tokens, or they
 * lack the scope. Throws on other errors (Twitch unreachable), which end nothing.
 */
export const readModeratedChannels = async (tokens: AccountTokenStore, account: TwitchAccount): Promise<string[] | undefined> => {
  const valid = await tokens.load(account);
  if (!valid || missingScopes(valid.identity, [MODERATED_CHANNELS_SCOPE]).length) return undefined;
  return fetchModeratedChannelIds(valid.tokens.access_token, account.twitchId);
};

/**
 * Who the tokens of a panel login belong to, and the channels they moderate. Throws a LoginError when Twitch does not
 * accept them or they lack `scopes` (the ones the login asked for).
 */
export const identifyPanelLogin = async (
  tokens: Tokens,
  scopes: string[],
): Promise<Pick<PanelLoginResult, 'identity' | 'tokens' | 'tokenIdentity'>> => {
  const identity = await validateAccessToken(tokens.access_token);
  if (!identity) throw new LoginError('The panel login could not be validated.');
  const missing = missingScopes(identity, scopes);
  if (missing.length) throw new LoginError(`The panel login did not grant: ${missing.join(', ')}.`);
  let moderatedTwitchIds: string[];
  try {
    moderatedTwitchIds = await fetchModeratedChannelIds(tokens.access_token, identity.user_id);
  } catch {
    logger.error(`Could not read the channels ${identity.login} moderates.`);
    throw new LoginError('Twitch did not say which channels you moderate. Try again.');
  }
  logger.info(`${identity.login} logged in to the panel.`);
  return { identity: { twitchId: identity.user_id, login: identity.login, moderatedTwitchIds }, tokens, tokenIdentity: identity };
};

/** A path of this server, never another site: `/x`, not `//x` or `https://x`. */
export const isLocalPath = (value: unknown): value is string => (
  typeof value === 'string' && /^\/(?![/\\])\S*$/.test(value) && value.length <= 500
);

interface PendingPanelLogin {
  returnTo?: string;
  codeVerifier: string;
  scopes: string[];
  extended: boolean;
  expiresAt: number;
}

/**
 * The panel logins of one process. The panel login is also the broadcaster login: any Twitch account
 * may log in, its tokens become the account's and it gets its channel; what it may manage depends on
 * the channels it owns or moderates. It shares the login callback with the LoginFlow: its `state`
 * says which of them a redirect is for.
 */
export class PanelLoginFlow {
  private readonly pending = new Map<string, PendingPanelLogin>();

  constructor(private readonly now: () => number = Date.now) {}

  /** The Twitch page of a new panel login. */
  begin(returnTo?: string, { scopes = getPanelLoginRequestScopes(), extended = false }: BeginPanelLoginOptions = {}): { id: string; url: string } {
    this.purgeExpired();
    const id = randomBytes(32).toString('base64url');
    const codeVerifier = createCodeVerifier();
    this.pending.set(id, {
      returnTo: isLocalPath(returnTo) ? returnTo : undefined, codeVerifier, scopes, extended, expiresAt: this.now() + LOGIN_TTL_MS,
    });
    // Twitch shows which account logs in, so it can be switched; the second login goes on with the one just chosen.
    return { id, url: buildLoginUrl(scopes, id, codeVerifier, { forceVerify: !extended }) };
  }

  /** Whether a redirect with this state belongs to a panel login. */
  owns(state: string | undefined): boolean {
    this.purgeExpired();
    return !!state && this.pending.has(state);
  }

  /** Where the browser of a pending panel login goes back to, if it said so when it started. */
  returnToOf(state: string | undefined): string | undefined {
    this.purgeExpired();
    return state ? this.pending.get(state)?.returnTo : undefined;
  }

  /** Completes the panel login of `state` with the code Twitch sent. Single use. */
  async complete(state: string | undefined, code: string | undefined): Promise<PanelLoginResult> {
    const login = this.take(state);
    if (!code) throw new LoginError('Twitch did not send a login code.');
    const tokens = await fetchTokens(code, login.codeVerifier, 'the panel', login.scopes);
    return { ...await identifyPanelLogin(tokens, login.scopes), scopes: login.scopes, extended: login.extended, returnTo: login.returnTo };
  }

  /** Ends a panel login that Twitch redirected back with an error. */
  fail(state: string | undefined, reason: string): LoginError {
    this.take(state);
    return new LoginError(`Twitch did not authorize the panel login: ${reason}.`);
  }

  private take(state: string | undefined): PendingPanelLogin {
    this.purgeExpired();
    const login = state ? this.pending.get(state) : undefined;
    if (!login) throw new LoginError(UNKNOWN_LOGIN_MESSAGE);
    this.pending.delete(state!);
    return login;
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [id, login] of this.pending) if (login.expiresAt <= now) this.pending.delete(id);
  }
}
