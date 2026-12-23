import { randomBytes } from 'crypto';
import logger from '@runge-bot/core/utils/logger';
import {
  type DeviceAuthorization, getPanelLoginRequestScopes, missingScopes, pollDeviceAuthorization, startDeviceAuthorization,
} from './auth';
import { type AccountLoginPlan, LoginError, LoginFlow, type LoginRequest, type LoginResult, UNKNOWN_LOGIN_MESSAGE } from './loginFlow';
import { identifyPanelLogin, type PanelIdentity } from './panelLogin';

/**
 * Twitch logins with a code (Twitch's Device Code Flow), for the desktop app: the person authorizes it on Twitch's
 * activation page, in any browser or on a phone, signed in with a password, Google, or any other service, and the app
 * never shows a page of Twitch. Only the public app may use it.
 */

/** The panel's login (also the broadcaster's), or the login of an explicit account that runs a channel. */
export type DeviceLoginRequest = { kind: 'panel' } | ({ kind: 'account' } & LoginRequest);

/** What a finished login left: the panel's account, to open its session, or the account login's result. */
export type DeviceLoginOutcome =
  | { kind: 'panel'; identity: PanelIdentity; accountId: number }
  | { kind: 'account'; result: LoginResult };

export type DeviceLoginState =
  | {
    status: 'pending';
    userCode: string;
    verificationUri: string;
    expiresAt: number;
    /** The account that has to authorize it (an account login), so the person knows which one to use. */
    account?: string;
    /** A second code: the account that authorized the first one has more roles, whose scopes Twitch has to add. */
    again: boolean;
  }
  | { status: 'done'; outcome: DeviceLoginOutcome }
  | { status: 'failed'; error: string };

/** Logins waiting at once: someone who asks again and again only replaces their oldest. */
const MAX_PENDING_LOGINS = 10;
/** Twitch answers `slow_down` by asking for this much more time between questions (RFC 8628). */
const SLOW_DOWN_MS = 5_000;

interface PendingDeviceLogin {
  request: DeviceLoginRequest;
  /** An account login, checked when it started. */
  plan?: AccountLoginPlan;
  scopes: string[];
  /** The panel login's second code, for the scopes of every role of the account. */
  extended: boolean;
  authorization: DeviceAuthorization;
  expiresAt: number;
  intervalMs: number;
  nextPollAt: number;
  /** The question to Twitch on its way: whoever asks meanwhile waits for it. */
  polling?: Promise<DeviceLoginState>;
}

export class DeviceLoginFlow {
  private readonly pending = new Map<string, PendingDeviceLogin>();

  constructor(
    private readonly logins: LoginFlow,
    private readonly now: () => number = Date.now,
  ) {}

  /** Asks Twitch for a code. An account login is checked first (role, username, channel), as with a redirect. */
  async begin(request: DeviceLoginRequest): Promise<{ id: string; state: Extract<DeviceLoginState, { status: 'pending' }> }> {
    this.purgeExpired();
    const plan = request.kind === 'account' ? await this.logins.prepareAccountLogin(request) : undefined;
    const scopes = plan?.scopes ?? getPanelLoginRequestScopes();
    const authorization = await this.authorize(scopes);
    const id = randomBytes(32).toString('base64url');
    const login: PendingDeviceLogin = {
      request, plan, scopes, extended: false, ...this.timing(authorization), authorization,
    };
    while (this.pending.size >= MAX_PENDING_LOGINS) this.pending.delete(this.pending.keys().next().value!);
    this.pending.set(id, login);
    logger.info(plan ? `Awaiting the login code of ${plan.username}...` : 'Awaiting the login code of the panel...');
    return { id, state: this.pendingState(login) };
  }

  /**
   * Where a login is. It asks Twitch at most once per interval: between them it answers what it knew. A finished login
   * (done or failed) is told once; then it is unknown (undefined), as one that expired long ago or never existed.
   */
  async poll(id: string): Promise<DeviceLoginState | undefined> {
    const login = this.pending.get(id);
    if (!login) return undefined;
    login.polling ??= this.advance(id, login).finally(() => { login.polling = undefined; });
    const state = await login.polling;
    if (state.status === 'pending') return state;
    // Two questions at once: only the first one hears how it ended.
    if (this.pending.get(id) !== login) return undefined;
    this.pending.delete(id);
    return state;
  }

  /** Gives a login up: nothing it brings afterwards is stored. */
  cancel(id: string): boolean {
    return this.pending.delete(id);
  }

  private async advance(id: string, login: PendingDeviceLogin): Promise<DeviceLoginState> {
    const now = this.now();
    if (now >= login.expiresAt) return { status: 'failed', error: UNKNOWN_LOGIN_MESSAGE };
    if (now < login.nextPollAt) return this.pendingState(login);
    const answer = await pollDeviceAuthorization(login.authorization.deviceCode, login.scopes);
    const after = this.now();
    switch (answer.status) {
    case 'pending':
      login.nextPollAt = after + login.intervalMs;
      return this.pendingState(login);
    case 'slow-down':
      login.intervalMs += SLOW_DOWN_MS;
      login.nextPollAt = after + login.intervalMs;
      return this.pendingState(login);
    case 'unavailable':
      logger.info('Twitch did not answer whether the login code was authorized: asking again later.');
      login.nextPollAt = after + login.intervalMs;
      return this.pendingState(login);
    case 'refused':
      return { status: 'failed', error: `Twitch did not authorize the ${this.label(login)}: ${answer.reason}.` };
    case 'done':
      try {
        return await this.complete(id, login, answer.tokens);
      } catch (error) {
        const message = error instanceof LoginError ? error.message : 'Something went wrong. Try again.';
        if (!(error instanceof LoginError)) logger.error(`The ${this.label(login)} could not be completed:`, error);
        return { status: 'failed', error: message };
      }
    }
  }

  /** Stores what Twitch authorized, unless the login was given up meanwhile. */
  private async complete(id: string, login: PendingDeviceLogin, tokens: Parameters<LoginFlow['completeWithTokens']>[1]): Promise<DeviceLoginState> {
    const wanted = () => this.pending.get(id) === login;
    if (login.plan) {
      if (!wanted()) throw new LoginError(UNKNOWN_LOGIN_MESSAGE);
      return { status: 'done', outcome: { kind: 'account', result: await this.logins.completeWithTokens(login.plan, tokens) } };
    }
    const { identity, tokenIdentity } = await identifyPanelLogin(tokens, login.scopes);
    // The panel login is also the broadcaster login: an account that is also a bot keeps its bot's scopes.
    const scopes = await this.logins.getPanelLoginScopes(identity.twitchId);
    if (!wanted()) throw new LoginError(UNKNOWN_LOGIN_MESSAGE);
    const missing = missingScopes(tokenIdentity, scopes);
    if (missing.length) {
      if (login.extended) throw new LoginError(`The login did not grant: ${missing.join(', ')}.`);
      const authorization = await this.authorize(scopes);
      Object.assign(login, { scopes, extended: true, authorization, ...this.timing(authorization) });
      logger.info(`${identity.login} is also a bot: Twitch has to authorize the scopes of every role.`);
      return this.pendingState(login);
    }
    const { account } = await this.logins.completeBroadcaster(tokenIdentity, tokens, identity.moderatedTwitchIds);
    return { status: 'done', outcome: { kind: 'panel', identity, accountId: account.id } };
  }

  private async authorize(scopes: string[]): Promise<DeviceAuthorization> {
    try {
      return await startDeviceAuthorization(scopes);
    } catch (error) {
      throw new LoginError(error instanceof Error ? error.message : String(error));
    }
  }

  private timing(authorization: DeviceAuthorization): Pick<PendingDeviceLogin, 'expiresAt' | 'intervalMs' | 'nextPollAt'> {
    const now = this.now();
    return { expiresAt: now + authorization.expiresInMs, intervalMs: authorization.intervalMs, nextPollAt: now + authorization.intervalMs };
  }

  private pendingState(login: PendingDeviceLogin): Extract<DeviceLoginState, { status: 'pending' }> {
    const { userCode, verificationUri } = login.authorization;
    return {
      status: 'pending',
      userCode,
      verificationUri,
      expiresAt: login.expiresAt,
      ...(login.plan ? { account: login.plan.username } : {}),
      again: login.extended,
    };
  }

  /** How the user-facing errors name the login (the panel matches these words to translate them). */
  private label(login: PendingDeviceLogin): string {
    return login.plan ? `login of ${login.plan.username}` : 'panel login';
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [id, login] of this.pending) {
      if (login.expiresAt <= now && !login.polling) this.pending.delete(id);
    }
  }
}
