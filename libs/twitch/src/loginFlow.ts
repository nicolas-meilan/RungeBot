import { randomBytes } from 'crypto';
import type { Tokens, TwitchUser } from '@runge-bot/core/domain/accounts';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import { normalizeTwitchUsername } from '@runge-bot/core/utils/twitchUsername';
import {
  AccountRole, AccountTokenStore, buildLoginUrl, createCodeVerifier, fetchTokens, getScopesForRoles, missingScopes, validateAccessToken,
  ValidIdentity,
} from './auth';

/** How long a login waits for its redirect, and how long its result can be read afterwards. */
export const LOGIN_TTL_MS = 10 * 60 * 1000;

export const ACCOUNT_ROLES: readonly AccountRole[] = ['broadcaster', 'bot'];

/**
 * A login for an explicit account. A broadcaster login creates their channel; a bot login assigns
 * the bot to the channel of `channel` (a broadcaster that already logged in).
 */
export interface LoginRequest {
  role: AccountRole;
  username: string;
  channel?: string;
}

/** What a finished login left: the account that logged in and the channel it is for. */
export interface LoginResult {
  account: TwitchUser;
  /** The broadcaster of the channel. */
  channel: TwitchUser;
  /** Whether the channel has a bot and tokens for both accounts, so the bot can run it. */
  channelReady: boolean;
}

export type BeginLoginResult =
  | ({ status: 'ready' } & LoginResult)
  | { status: 'pending'; id: string; url: string };

export type LoginStatus =
  | { status: 'pending'; url: string }
  | ({ status: 'done' } & LoginResult)
  | { status: 'failed'; error: string };

/** What a login that expired, was used, or never started says. */
export const UNKNOWN_LOGIN_MESSAGE = 'This login is unknown or expired. Start it again.';

/** A login that cannot go on, with a message for the person logging in. */
export class LoginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LoginError';
  }
}

/**
 * A login of an explicit account, checked and ready to ask Twitch: the scopes it needs, and what its tokens must belong
 * to. Whatever way the tokens arrive (a redirect, or a code authorized on Twitch's activation page), completeWithTokens
 * stores them only for that account.
 */
export interface AccountLoginPlan {
  username: string;
  role: AccountRole;
  /** For a bot: the broadcaster whose channel it runs. */
  channel?: TwitchUser;
  scopes: string[];
  storedTwitchId?: string;
}

interface PendingLogin extends AccountLoginPlan {
  returnTo?: string;
  url: string;
  /** PKCE: the authorization code of this login is only exchanged with it. */
  codeVerifier: string;
  expiresAt: number;
  settle: { resolve: (result: LoginResult) => void; reject: (error: Error) => void };
  result: Promise<LoginResult>;
}

interface FinishedLogin {
  status: LoginStatus;
  expiresAt: number;
}

export interface BeginLoginOptions {
  /** Skips Twitch when the stored tokens of the account already have every scope it needs. */
  reuseStoredTokens?: boolean;
  /** Where the browser goes after the login (a path the caller already checked). */
  returnTo?: string;
}

export interface LoginFlowOptions {
  /**
   * Called when a login leaves a channel ready to run. The login does not wait for it, and its
   * errors are logged.
   */
  onChannelReady?: (channelId: number) => void | Promise<void>;
  now?: () => number;
}

/**
 * The Twitch logins of one process. Each login is for an explicit account: it asks for the scopes of
 * every role that account has, uses force_verify, and only stores the tokens when that same account
 * authorized it. Its random ID travels as the OAuth `state`, so a redirect only completes the login
 * that opened it, once.
 */
export class LoginFlow {
  private readonly pending = new Map<string, PendingLogin>();
  private readonly finished = new Map<string, FinishedLogin>();
  private readonly now: () => number;

  constructor(
    private readonly repos: Repositories,
    private readonly tokens: AccountTokenStore,
    private readonly options: LoginFlowOptions = {},
  ) {
    this.now = options.now ?? Date.now;
  }

  /**
   * Starts a login. With `reuseStoredTokens`, an account whose stored tokens already have every
   * scope it needs is not sent to Twitch: it is assigned right away ("ready").
   */
  async begin(request: LoginRequest, { reuseStoredTokens = true, returnTo }: BeginLoginOptions = {}): Promise<BeginLoginResult> {
    this.purgeExpired();
    const plan = await this.prepareAccountLogin(request);
    const { username, channel, scopes } = plan;
    const stored = plan.storedTwitchId ? await this.repos.users.getUserByTwitchUsername(username) : undefined;
    if (stored && reuseStoredTokens) {
      const current = await this.tokens.load(stored);
      if (current) {
        const missing = missingScopes(current.identity, scopes);
        if (!missing.length) {
          logger.info(`${username} is already logged in.`);
          return { status: 'ready', ...await this.finish(request.role, stored, channel) };
        }
        logger.info(`${username} has to log in again to grant: ${missing.join(', ')}.`);
      }
    }

    const id = randomBytes(32).toString('base64url');
    const codeVerifier = createCodeVerifier();
    const url = buildLoginUrl(scopes, id, codeVerifier);
    let settle!: PendingLogin['settle'];
    const result = new Promise<LoginResult>((resolve, reject) => { settle = { resolve, reject }; });
    // wait() may never be called: a failed login must not be an unhandled rejection.
    result.catch(() => undefined);
    this.pending.set(id, { ...plan, returnTo, url, codeVerifier, expiresAt: this.now() + LOGIN_TTL_MS, settle, result });
    logger.info(`Awaiting login for ${username}...`);
    return { status: 'pending', id, url };
  }

  /**
   * Checks a login of an explicit account and finds the scopes it needs (those of every role the account has), without
   * asking Twitch yet.
   */
  async prepareAccountLogin(request: LoginRequest): Promise<AccountLoginPlan> {
    if (!ACCOUNT_ROLES.includes(request.role)) throw new LoginError('The role must be broadcaster or bot.');
    const username = normalizeTwitchUsername(request.username ?? '');
    if (!username) throw new LoginError(`"${request.username ?? ''}" is not a valid Twitch username.`);
    const channel = request.role === 'bot' ? await this.findChannel(request.channel) : undefined;
    const stored = await this.repos.users.getUserByTwitchUsername(username);
    const scopes = getScopesForRoles(await this.getRequiredRoles(stored, request.role));
    return { username, role: request.role, channel, scopes, storedTwitchId: stored?.twitchId };
  }

  /**
   * Stores the tokens of a prepared login when they belong to its account and grant its scopes, and creates its
   * channel or assigns its bot. Throws a LoginError, and stores nothing, otherwise.
   */
  async completeWithTokens(plan: AccountLoginPlan, tokens: Tokens): Promise<LoginResult> {
    const { username, scopes } = plan;
    const identity = await validateAccessToken(tokens.access_token);
    if (!identity) throw new LoginError(`The access token for ${username} could not be validated.`);
    if (identity.login !== username) {
      throw new LoginError(`Twitch authorized "${identity.login}", not "${username}". Log in to Twitch as ${username} and try again.`);
    }
    if (plan.storedTwitchId && identity.user_id !== plan.storedTwitchId) {
      throw new LoginError(`"${username}" now belongs to another Twitch account than the stored one.`);
    }
    const missing = missingScopes(identity, scopes);
    if (missing.length) throw new LoginError(`The login of ${username} did not grant: ${missing.join(', ')}.`);

    const account = await this.repos.tokens.saveAccountTokens(identity, tokens);
    logger.info('Login success');
    return this.finish(plan.role, account, plan.channel);
  }

  /** Completes the login whose `state` came back in the redirect, with the code Twitch sent. */
  async complete(state: string | undefined, code: string | undefined): Promise<LoginResult> {
    const login = this.takePending(state);
    try {
      if (!code) throw new LoginError('Twitch did not send a login code.');
      const result = await this.storeLogin(login, code);
      this.settle(state!, login, { status: 'done', ...result });
      return result;
    } catch (error) {
      const failure = error instanceof LoginError ? error : new LoginError(error instanceof Error ? error.message : String(error));
      this.settle(state!, login, { status: 'failed', error: failure.message }, failure);
      throw failure;
    }
  }

  /** Ends a login that Twitch redirected back with an error (for example, the person cancelled it). */
  fail(state: string | undefined, reason: string): LoginError {
    const login = this.takePending(state);
    const failure = new LoginError(`Twitch did not authorize the login of ${login.username}: ${reason}.`);
    this.settle(state!, login, { status: 'failed', error: failure.message }, failure);
    return failure;
  }

  /** Where a login is, or undefined for an unknown or expired one. */
  status(id: string): LoginStatus | undefined {
    this.purgeExpired();
    const login = this.pending.get(id);
    if (login) return { status: 'pending', url: login.url };
    return this.finished.get(id)?.status;
  }

  /** Whether a login with this state waits for its redirect. */
  isPending(state: string | undefined): boolean {
    this.purgeExpired();
    return !!state && this.pending.has(state);
  }

  /** Where the browser of a pending login goes back to, if it said so when it started. */
  returnToOf(state: string | undefined): string | undefined {
    this.purgeExpired();
    return state ? this.pending.get(state)?.returnTo : undefined;
  }

  /** Resolves when the login finishes; rejects when it fails or expires. */
  wait(id: string): Promise<LoginResult> {
    const login = this.pending.get(id);
    if (!login) return Promise.reject(new LoginError(UNKNOWN_LOGIN_MESSAGE));
    const timeout = setTimeout(() => {
      if (this.pending.get(id) !== login) return;
      this.pending.delete(id);
      login.settle.reject(new LoginError(`The login of ${login.username} expired. Start it again.`));
    }, Math.max(0, login.expiresAt - this.now()));
    return login.result.finally(() => clearTimeout(timeout));
  }

  private takePending(state: string | undefined): PendingLogin {
    this.purgeExpired();
    const login = state ? this.pending.get(state) : undefined;
    if (!login) throw new LoginError(UNKNOWN_LOGIN_MESSAGE);
    // One use: a second redirect with the same state finds nothing.
    this.pending.delete(state!);
    return login;
  }

  private settle(id: string, login: PendingLogin, status: LoginStatus, error?: Error): void {
    this.finished.set(id, { status, expiresAt: this.now() + LOGIN_TTL_MS });
    if (status.status === 'done') login.settle.resolve(status);
    else login.settle.reject(error!);
  }

  private async storeLogin(login: PendingLogin, code: string): Promise<LoginResult> {
    const tokens = await fetchTokens(code, login.codeVerifier, login.username, login.scopes);
    return this.completeWithTokens(login, tokens);
  }

  /**
   * The scopes a panel login of this Twitch account needs: the broadcaster's, plus those of the other
   * roles the account already has (its own bot, or the bot of other channels), so storing its tokens
   * never takes a scope away from them.
   */
  async getPanelLoginScopes(twitchId: string): Promise<string[]> {
    return getScopesForRoles(await this.getRequiredRoles(await this.repos.users.getUserByTwitchId(twitchId), 'broadcaster'));
  }

  /**
   * Stores the tokens of a panel login as the account's and creates its channel, like a broadcaster
   * login: the panel login is the broadcaster login. The caller checked that they have every scope of
   * getPanelLoginScopes. A channel without a bot gets the account as its bot when the login granted the
   * bot's scopes too, so one login leaves it ready; an older login without them leaves it without a bot,
   * and so does the login of someone who moderates another channel of this installation (they came to
   * manage that one: their own chat gets no bot they did not ask for). `moderatedTwitchIds`: the channels
   * the account moderates, as the panel login read them.
   */
  async completeBroadcaster(identity: ValidIdentity, tokens: Tokens, moderatedTwitchIds: readonly string[] = []): Promise<LoginResult> {
    const account = await this.repos.tokens.saveAccountTokens(identity, tokens);
    logger.info(`${identity.login} logged in as a broadcaster through the panel.`);
    await this.repos.channels.ensureChannelSettings(account.id);
    if (await this.becomesOwnBot(account, identity, moderatedTwitchIds)) {
      await this.repos.channels.assignBotToChannel(account.id, await this.repos.channels.ensureBot(account.id));
      logger.info(`${identity.login} is now the bot of its own channel.`);
    }
    return this.finish('broadcaster', account, undefined);
  }

  /** Whether a panel login makes the account its own channel's bot (see completeBroadcaster). */
  private async becomesOwnBot(account: TwitchUser, identity: ValidIdentity, moderatedTwitchIds: readonly string[]): Promise<boolean> {
    if (missingScopes(identity, getScopesForRoles(['bot'])).length) return false;
    if (await this.repos.channels.getChannelBot(account.twitchUsername)) return false;
    const moderated = new Set(moderatedTwitchIds);
    return !(await this.repos.channels.getChannels()).some(({ twitchId }) => twitchId !== account.twitchId && moderated.has(twitchId));
  }

  /** Creates the broadcaster's channel or assigns the bot to its channel, and reports a ready channel. */
  private async finish(role: AccountRole, account: TwitchUser, channel: TwitchUser | undefined): Promise<LoginResult> {
    const broadcaster = role === 'broadcaster' ? account : channel!;
    if (role === 'broadcaster') {
      await this.repos.channels.ensureChannelSettings(account.id);
    } else {
      await this.repos.channels.assignBotToChannel(broadcaster.id, await this.repos.channels.ensureBot(account.id));
    }
    const channelReady = (await this.repos.channels.getReadyChannels())
      .some((ready) => ready.broadcaster.id === broadcaster.id);
    const { onChannelReady } = this.options;
    if (channelReady && onChannelReady) {
      void (async () => onChannelReady(broadcaster.id))().catch((error: unknown) => {
        logger.error(`Channel ${broadcaster.twitchUsername} could not be started:`, error);
      });
    }
    return { account, channel: broadcaster, channelReady };
  }

  /** The broadcaster whose channel a bot login is for: it must have logged in first. */
  private async findChannel(channelArgument: string | undefined): Promise<TwitchUser> {
    const name = normalizeTwitchUsername(channelArgument ?? '');
    if (!name) throw new LoginError('A bot login needs the channel (the broadcaster\'s username) it is for.');
    const broadcaster = await this.repos.users.getUserByTwitchUsername(name);
    if (!broadcaster || !(await this.repos.channels.getAccountRoles(broadcaster.id)).broadcaster) {
      throw new LoginError(`${name} has no channel yet: log in the broadcaster first.`);
    }
    return broadcaster;
  }

  /** The roles an account already has in any channel, plus the one it is being logged in for. */
  private async getRequiredRoles(user: TwitchUser | undefined, role: AccountRole): Promise<AccountRole[]> {
    const roles = new Set<AccountRole>([role]);
    if (user) {
      const { broadcaster, bot } = await this.repos.channels.getAccountRoles(user.id);
      if (broadcaster) roles.add('broadcaster');
      if (bot) roles.add('bot');
    }
    return [...roles];
  }

  private purgeExpired(): void {
    const now = this.now();
    for (const [id, login] of this.pending) {
      if (login.expiresAt <= now) {
        this.pending.delete(id);
        login.settle.reject(new LoginError(`The login of ${login.username} expired. Start it again.`));
      }
    }
    for (const [id, login] of this.finished) {
      if (login.expiresAt <= now) this.finished.delete(id);
    }
  }
}
