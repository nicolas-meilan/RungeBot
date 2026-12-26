import { createHash } from 'crypto';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootSchemaOnly, getBootedRepos } from '../../helpers/app';
import { getFreePort, useMockNetwork } from '../../helpers/network';
import logger from '@runge-bot/core/utils/logger';
import type { TwitchUser } from '@runge-bot/core/domain/accounts';
import type { LoginFlow, LoginFlowOptions } from '@runge-bot/twitch/loginFlow';

const network = useMockNetwork();

type Auth = typeof import('@runge-bot/twitch/auth');
type Flows = typeof import('@runge-bot/twitch/loginFlow');
type Pages = typeof import('@runge-bot/twitch/loginPages');
let auth: Auth;
let flows: Flows;
let pages: Pages;
let flow: LoginFlow;
const onChannelReady = vi.fn();

const VALIDATE_URL = 'https://id.twitch.tv/oauth2/validate';
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const REDIRECT_URI = 'http://localhost:7788/auth/twitch/callback';
const BROADCASTER_SCOPES = [
  'bits:read',
  'channel:edit:commercial',
  'channel:manage:ads',
  'channel:manage:broadcast',
  'channel:manage:moderators',
  'channel:manage:polls',
  'channel:manage:predictions',
  'channel:manage:raids',
  'channel:manage:vips',
  'channel:read:ads',
  'channel:read:redemptions',
  'channel:read:subscriptions',
  'moderator:manage:announcements',
  'moderator:manage:blocked_terms',
  'moderator:manage:chat_messages',
  'moderator:manage:chat_settings',
  'moderator:manage:shield_mode',
  'moderator:manage:shoutouts',
  'moderator:manage:warnings',
  'moderator:read:chatters',
  'moderator:read:followers',
  'user:read:moderated_channels',
];
const BOT_SCOPES = ['chat:edit', 'chat:read', 'clips:edit', 'moderator:manage:banned_users', 'moderator:read:followers'];
const ALL_SCOPES = [...new Set([...BROADCASTER_SCOPES, ...BOT_SCOPES])].sort();
const STREAMER = { user_id: '1001', login: 'Streamer', scopes: BROADCASTER_SCOPES };
const BOT = { user_id: '2002', login: 'botty', scopes: BOT_SCOPES };

type Identity = { user_id: string; login: string; scopes?: string[]; client_id?: string };
type TokenRequest = Record<string, string>;
const tokenRequests: TokenRequest[] = [];

const validTokens = (identities: Record<string, Identity | Record<string, never>>) => network.use(
  http.get(VALIDATE_URL, ({ request }) => {
    const token = request.headers.get('authorization')?.replace('Bearer ', '') ?? '';
    const identity = identities[token];
    return identity ? HttpResponse.json({ ...identity, expires_in: 3600 }) : HttpResponse.json({ status: 401 }, { status: 401 });
  }),
);

const tokenEndpoint = (answer: { access_token: string; refresh_token: string } | { error: string; status: number; message?: string }) => network.use(
  http.post(TOKEN_URL, ({ request }) => {
    tokenRequests.push(Object.fromEntries(new URL(request.url).searchParams));
    return 'error' in answer
      ? HttpResponse.json({ error: answer.error, status: answer.status, message: answer.message }, { status: answer.status })
      : HttpResponse.json(answer);
  }),
);

/** Stores tokens for an account, as a finished login does. */
const storeTokens = (identity: Identity, access_token: string) => getBootedRepos().tokens.saveAccountTokens(
  { user_id: identity.user_id, login: identity.login.toLowerCase() },
  { access_token, refresh_token: `${access_token}-r` },
);

const createChannel = async (identity: Identity): Promise<TwitchUser> => {
  const user = await storeTokens(identity, `${identity.login.toLowerCase()}-a`);
  await getBootedRepos().channels.ensureChannelSettings(user.id);
  return user;
};

const createFlow = (options: LoginFlowOptions = {}) => new flows.LoginFlow(
  getBootedRepos(),
  auth.createAccountTokenStore(getBootedRepos()),
  { onChannelReady, ...options },
);

/** Starts a login that has to go to Twitch, and returns its ID and the authorization URL. */
const beginPending = async (request: Parameters<LoginFlow['begin']>[0], options?: Parameters<LoginFlow['begin']>[1]) => {
  const started = await flow.begin(request, options);
  if (started.status !== 'pending') throw new Error(`The login is ${started.status}.`);
  return { id: started.id, url: new URL(started.url) };
};

beforeEach(async () => {
  tokenRequests.splice(0);
  onChannelReady.mockReset();
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
  await bootSchemaOnly();
  auth = await import('@runge-bot/twitch/auth');
  flows = await import('@runge-bot/twitch/loginFlow');
  pages = await import('@runge-bot/twitch/loginPages');
  flow = createFlow();
});

describe('getScopesForRoles', () => {
  it('joins the scopes of every role without repeats, in a stable order', () => {
    expect(auth.getScopesForRoles(['broadcaster'])).toEqual(BROADCASTER_SCOPES);
    expect(auth.getScopesForRoles(['bot', 'broadcaster', 'bot'])).toEqual(ALL_SCOPES);
  });
});

describe('broadcaster login', () => {
  it('sends the account to Twitch with force_verify, its scopes, and a state, then stores the tokens and creates the channel', async () => {
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: STREAMER });
    const { id, url } = await beginPending({ role: 'broadcaster', username: '@Streamer' });

    expect(url.origin + url.pathname).toBe('https://id.twitch.tv/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'test-client-id',
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: BROADCASTER_SCOPES.join(' '),
      state: id,
      code_challenge: expect.any(String),
      code_challenge_method: 'S256',
      force_verify: 'true',
    });
    expect(id).toMatch(/^[\w-]{43}$/);
    expect(flow.status(id)).toEqual({ status: 'pending', url: url.toString() });

    const result = await flow.complete(id, 'the-code');
    expect(result).toMatchObject({
      account: { twitchId: '1001', twitchUsername: 'streamer' },
      channel: { twitchId: '1001' },
      channelReady: false,
    });
    expect(tokenRequests[0]).toMatchObject({
      client_id: 'test-client-id', client_secret: 'test-client-secret', grant_type: 'authorization_code', code: 'the-code', redirect_uri: REDIRECT_URI,
    });
    // PKCE: the code is exchanged with the verifier of the challenge the authorization page got.
    const challenge = createHash('sha256').update(tokenRequests[0].code_verifier).digest('base64url');
    expect(challenge).toBe(url.searchParams.get('code_challenge'));
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toEqual({ access_token: 'fresh', refresh_token: 'fresh-r' });
    await expect(getBootedRepos().channels.getAccountRoles(result.account.id)).resolves.toEqual({ broadcaster: true, bot: false });
    expect(flow.status(id)).toMatchObject({ status: 'done', account: { twitchId: '1001' } });
    expect(onChannelReady).not.toHaveBeenCalled();
  });

  it('does not send to Twitch an account whose stored tokens have every scope it needs, unless asked to', async () => {
    await storeTokens(STREAMER, 'stored');
    validTokens({ stored: STREAMER });
    await expect(flow.begin({ role: 'broadcaster', username: 'streamer' })).resolves.toMatchObject({
      status: 'ready', account: { twitchId: '1001' }, channelReady: false,
    });
    expect(logger.info).toHaveBeenCalledWith('streamer is already logged in.');
    await expect(flow.begin({ role: 'broadcaster', username: 'streamer' }, { reuseStoredTokens: false }))
      .resolves.toMatchObject({ status: 'pending' });
  });

  it('logs in again when the stored tokens lack a scope', async () => {
    await storeTokens(STREAMER, 'stored');
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ stored: { ...STREAMER, scopes: ['bits:read'] }, fresh: STREAMER });
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    expect(logger.info).toHaveBeenCalledWith(`streamer has to log in again to grant: ${BROADCASTER_SCOPES.slice(1).join(', ')}.`);
    await flow.complete(id, 'code');
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toMatchObject({ access_token: 'fresh' });
  });

  it('logs in again when the stored refresh token expired', async () => {
    await storeTokens(STREAMER, 'stored');
    validTokens({ fresh: STREAMER });
    let calls = 0;
    network.use(http.post(TOKEN_URL, () => {
      calls += 1;
      return calls === 1
        ? HttpResponse.json({ error: 'invalid_grant' }, { status: 400 })
        : HttpResponse.json({ access_token: 'fresh', refresh_token: 'fresh-r' });
    }));
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    await flow.complete(id, 'code');
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toMatchObject({ access_token: 'fresh' });
  });

  it.each([
    ['another account authorized the login', { user_id: '9', login: 'otro', scopes: BROADCASTER_SCOPES },
      'Twitch authorized "otro", not "streamer". Log in to Twitch as streamer and try again.'],
    ['the login did not grant every scope', { ...STREAMER, scopes: BROADCASTER_SCOPES.slice(1) },
      'The login of streamer did not grant: bits:read.'],
  ])('stores nothing when %s', async (_case, identity, message) => {
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: identity });
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    const failure = flow.wait(id);
    await expect(flow.complete(id, 'code')).rejects.toThrow(new flows.LoginError(message));
    await expect(failure).rejects.toThrow(message);
    expect(flow.status(id)).toEqual({ status: 'failed', error: message });
    await expect(getBootedRepos().users.getUserByTwitchUsername('streamer')).resolves.toBeUndefined();
    await expect(getBootedRepos().users.getUserByTwitchUsername('otro')).resolves.toBeUndefined();
  });

  it('stores nothing when the username now belongs to another Twitch account', async () => {
    await getBootedRepos().users.ensureUser('1001', 'streamer');
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: { ...STREAMER, user_id: '5' } });
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    await expect(flow.complete(id, 'code')).rejects.toThrow('"streamer" now belongs to another Twitch account than the stored one.');
    await expect(getBootedRepos().tokens.loadAccountTokens('5')).resolves.toBeUndefined();
  });

  it('fails when Twitch does not return the tokens', async () => {
    tokenEndpoint({ error: 'bad', status: 400 });
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    await expect(flow.complete(id, 'code')).rejects.toThrow('Twitch did not return the tokens of the login. Try again.');
  });

  it('asks the bot of another channel for the scopes of both roles', async () => {
    const other = await createChannel({ user_id: '3003', login: 'other', scopes: BROADCASTER_SCOPES });
    const bot = await storeTokens(BOT, 'bot-a');
    await getBootedRepos().channels.assignBotToChannel(other.id, await getBootedRepos().channels.ensureBot(bot.id));
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ 'bot-a': BOT, fresh: { ...BOT, scopes: ALL_SCOPES } });
    const { id, url } = await beginPending({ role: 'broadcaster', username: 'botty' });
    expect(url.searchParams.get('scope')).toBe(ALL_SCOPES.join(' '));
    await flow.complete(id, 'code');
    await expect(getBootedRepos().channels.getAccountRoles(bot.id)).resolves.toEqual({ broadcaster: true, bot: true });
  });
});

describe('bot login', () => {
  it('logs in the bot with the bot scopes, assigns it to the channel, and starts the channel', async () => {
    const broadcaster = await createChannel(STREAMER);
    tokenEndpoint({ access_token: 'bot-fresh', refresh_token: 'bot-fresh-r' });
    validTokens({ 'bot-fresh': BOT });
    const { id, url } = await beginPending({ role: 'bot', username: 'botty', channel: '@Streamer' });
    expect(url.searchParams.get('scope')).toBe(BOT_SCOPES.join(' '));
    await expect(flow.complete(id, 'bot-code')).resolves.toMatchObject({
      account: { twitchId: '2002', twitchUsername: 'botty' },
      channel: { id: broadcaster.id },
      channelReady: true,
    });
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchId: '2002' });
    await vi.waitFor(() => expect(onChannelReady).toHaveBeenCalledWith(broadcaster.id));
  });

  it('only assigns a bot that is already logged in for another channel', async () => {
    const other = await createChannel({ user_id: '3003', login: 'other', scopes: BROADCASTER_SCOPES });
    const bot = await storeTokens(BOT, 'bot-a');
    await getBootedRepos().channels.assignBotToChannel(other.id, await getBootedRepos().channels.ensureBot(bot.id));
    const broadcaster = await createChannel(STREAMER);
    validTokens({ 'bot-a': BOT });
    await expect(flow.begin({ role: 'bot', username: 'botty', channel: 'streamer' })).resolves.toMatchObject({
      status: 'ready', account: { twitchId: '2002' }, channelReady: true,
    });
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchId: '2002' });
    await expect(getBootedRepos().channels.getChannelBot('other')).resolves.toMatchObject({ twitchId: '2002' });
    await vi.waitFor(() => expect(onChannelReady).toHaveBeenCalledWith(broadcaster.id));
  });

  it('lets the broadcaster be their own bot, with the scopes of both roles', async () => {
    const broadcaster = await createChannel(STREAMER);
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ 'streamer-a': STREAMER, fresh: { ...STREAMER, scopes: ALL_SCOPES } });
    const { id, url } = await beginPending({ role: 'bot', username: 'streamer', channel: 'streamer' });
    expect(logger.info).toHaveBeenCalledWith('streamer has to log in again to grant: chat:edit, chat:read, clips:edit, moderator:manage:banned_users.');
    expect(url.searchParams.get('scope')).toBe(ALL_SCOPES.join(' '));
    await expect(flow.complete(id, 'code')).resolves.toMatchObject({ account: { twitchId: '1001' } });
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchId: '1001' });
    await expect(getBootedRepos().channels.getAccountRoles(broadcaster.id)).resolves.toEqual({ broadcaster: true, bot: true });
  });

  it('logs a channel that cannot start without failing the login', async () => {
    await createChannel(STREAMER);
    await storeTokens(BOT, 'bot-a');
    validTokens({ 'bot-a': BOT });
    onChannelReady.mockRejectedValue(new Error('chat down'));
    await expect(flow.begin({ role: 'bot', username: 'botty', channel: 'streamer' })).resolves.toMatchObject({ status: 'ready' });
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Channel streamer could not be started:', new Error('chat down')));
  });
});

describe('login requests that cannot start', () => {
  it.each([
    [{ role: 'broadcaster', username: 'no valid' }, '"no valid" is not a valid Twitch username.'],
    [{ role: 'admin', username: 'streamer' }, 'The role must be broadcaster or bot.'],
    [{ role: 'bot', username: 'botty' }, 'A bot login needs the channel (the broadcaster\'s username) it is for.'],
    [{ role: 'bot', username: 'botty', channel: 'nadie' }, 'nadie has no channel yet: log in the broadcaster first.'],
  ])('rejects %j', async (request, message) => {
    await expect(flow.begin(request as Parameters<LoginFlow['begin']>[0])).rejects.toThrow(new flows.LoginError(message));
  });

  it('rejects a bot login for an account that is not a broadcaster', async () => {
    await storeTokens(BOT, 'bot-a');
    await expect(flow.begin({ role: 'bot', username: 'streamer', channel: 'botty' }))
      .rejects.toThrow('botty has no channel yet: log in the broadcaster first.');
  });
});

describe('login redirects', () => {
  it('completes a login once: an unknown or used state fails', async () => {
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: STREAMER });
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    await expect(flow.complete('other-state', 'code')).rejects.toThrow('This login is unknown or expired. Start it again.');
    await expect(flow.complete(undefined, 'code')).rejects.toThrow('This login is unknown or expired. Start it again.');
    await flow.complete(id, 'code');
    await expect(flow.complete(id, 'code')).rejects.toThrow('This login is unknown or expired. Start it again.');
    expect(tokenRequests).toHaveLength(1);
  });

  it('remembers where a pending login goes back to, until it is used', async () => {
    const back = await beginPending({ role: 'broadcaster', username: 'streamer' }, { returnTo: '/setup' });
    const plain = await beginPending({ role: 'broadcaster', username: 'streamer' });
    expect(flow.returnToOf(back.id)).toBe('/setup');
    expect(flow.returnToOf(plain.id)).toBeUndefined();
    expect(flow.returnToOf(undefined)).toBeUndefined();
    flow.fail(back.id, 'access_denied');
    expect(flow.returnToOf(back.id)).toBeUndefined();
  });

  it('fails a redirect without a code, and one with an error from Twitch', async () => {
    const first = await beginPending({ role: 'broadcaster', username: 'streamer' });
    await expect(flow.complete(first.id, undefined)).rejects.toThrow('Twitch did not send a login code.');
    const second = await beginPending({ role: 'broadcaster', username: 'streamer' });
    expect(flow.fail(second.id, 'The user denied you access')).toEqual(
      new flows.LoginError('Twitch did not authorize the login of streamer: The user denied you access.'),
    );
    expect(flow.status(second.id)).toEqual({ status: 'failed', error: 'Twitch did not authorize the login of streamer: The user denied you access.' });
    expect(tokenRequests).toEqual([]);
  });

  it('expires a login that never comes back, and forgets its result later', async () => {
    let now = 1_000;
    flow = createFlow({ now: () => now });
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    const waiting = flow.wait(id);
    now += flows.LOGIN_TTL_MS;
    expect(flow.status(id)).toBeUndefined();
    await expect(waiting).rejects.toThrow('The login of streamer expired. Start it again.');
    await expect(flow.complete(id, 'code')).rejects.toThrow('This login is unknown or expired. Start it again.');
    await expect(flow.wait(id)).rejects.toThrow('This login is unknown or expired. Start it again.');

    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: STREAMER });
    const second = await beginPending({ role: 'broadcaster', username: 'streamer' });
    await flow.complete(second.id, 'code');
    expect(flow.status(second.id)).toMatchObject({ status: 'done' });
    now += flows.LOGIN_TTL_MS;
    expect(flow.status(second.id)).toBeUndefined();
  });
});

describe('login pages', () => {
  it('answers the callback with a page for the result, escaping what it shows', async () => {
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: STREAMER });
    const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
    const done = await pages.handleLoginCallback(flow, { state: id, code: 'code' });
    expect(done.status).toBe(200);
    expect(done.html).toContain('streamer is logged in for the channel streamer. Log in its bot to finish. You can close this window.');

    const second = await beginPending({ role: 'broadcaster', username: 'streamer' }, { reuseStoredTokens: false });
    const denied = await pages.handleLoginCallback(flow, { state: second.id, error: 'access_denied', error_description: '<b>no</b>' });
    expect(denied.status).toBe(400);
    expect(denied.html).toContain('Twitch did not authorize the login of streamer: &lt;b&gt;no&lt;/b&gt;.');
    expect(denied.html).not.toContain('<b>');

    await expect(pages.handleLoginCallback(flow, { state: 'nope', code: 'code' })).resolves.toMatchObject({ status: 400 });
  });

  it('hides unexpected errors behind a generic page', () => {
    const page = pages.loginErrorPage(new Error('db down'));
    expect(page).toMatchObject({ status: 500 });
    expect(page.html).not.toContain('db down');
    expect(logger.error).toHaveBeenCalledWith('Login failed:', new Error('db down'));
  });

  describe('the callback server of scripts', () => {
    let server: Awaited<ReturnType<Pages['startLoginCallbackServer']>> | undefined;
    afterEach(async () => {
      if (server) await pages.closeServer(server);
      server = undefined;
    });

    it('only answers the callback path', async () => {
      const port = await getFreePort();
      server = await pages.startLoginCallbackServer(flow, port);
      tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
      validTokens({ fresh: STREAMER });
      const { id } = await beginPending({ role: 'broadcaster', username: 'streamer' });
      const waiting = flow.wait(id);

      expect((await fetch(`http://127.0.0.1:${port}/favicon.ico`)).status).toBe(404);
      const response = await fetch(`http://127.0.0.1:${port}/auth/twitch/callback?code=code&state=${id}`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      await expect(waiting).resolves.toMatchObject({ account: { twitchId: '1001' } });
    });

    it('rejects when the port is taken', async () => {
      const port = await getFreePort();
      server = await pages.startLoginCallbackServer(flow, port);
      await expect(pages.startLoginCallbackServer(flow, port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
    });
  });
});

describe('createAccountTokenStore', () => {
  it('shares one refresh between concurrent reads of the same account', async () => {
    await storeTokens(STREAMER, 'old');
    validTokens({ new: STREAMER });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    const store = auth.createAccountTokenStore(getBootedRepos());
    const account = { twitchId: '1001', twitchUsername: 'streamer' };
    const results = await Promise.all([store.get(account), store.get(account), store.load(account)]);
    expect(results.map((result) => (result && 'tokens' in result ? result.tokens : result))).toEqual([
      { access_token: 'new', refresh_token: 'new-r' },
      { access_token: 'new', refresh_token: 'new-r' },
      { access_token: 'new', refresh_token: 'new-r' },
    ]);
    expect(tokenRequests).toHaveLength(1);

    // Once it finished, the next read validates the stored tokens again.
    await expect(store.get(account)).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    expect(tokenRequests).toHaveLength(1);
  });
});

describe('getAccountTokens', () => {
  const BROADCASTER_ACCOUNT = { twitchId: '1001', twitchUsername: 'streamer' };

  beforeEach(async () => {
    await storeTokens(STREAMER, 'user-a');
  });

  it('returns the valid tokens of the account without a login or a refresh', async () => {
    validTokens({ 'user-a': STREAMER });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'user-a', refresh_token: 'user-a-r' });
    expect(tokenRequests).toEqual([]);
  });

  it('returns nothing for an account without tokens', async () => {
    await expect(auth.getAccountTokens(getBootedRepos(), { twitchId: '9', twitchUsername: 'nadie' })).resolves.toBeUndefined();
  });

  it('rejects stored tokens that Twitch says belong to another account', async () => {
    validTokens({ 'user-a': { user_id: '9', login: 'otro' } });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT))
      .rejects.toThrow('The stored token of "streamer" belongs to "otro".');
  });

  it('treats an incomplete identity as an invalid token', async () => {
    validTokens({ 'user-a': {}, new: STREAMER });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
  });

  it('refreshes expired tokens and stores them, updating the login', async () => {
    validTokens({ new: { user_id: '1001', login: 'Streamer_Renamed' } });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    expect(tokenRequests).toEqual([{
      client_id: 'test-client-id', client_secret: 'test-client-secret', grant_type: 'refresh_token', refresh_token: 'user-a-r',
    }]);
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    expect((await getBootedRepos().users.getUserByTwitchId('1001'))?.twitchUsername).toBe('streamer_renamed');
  });

  it('refuses refreshed tokens of another account or that cannot be validated', async () => {
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    validTokens({ new: { user_id: '9', login: 'otro' } });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).rejects.toThrow('belongs to "otro"');
    validTokens({});
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).rejects.toThrow('could not be validated');
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toMatchObject({ access_token: 'user-a' });
  });

  it('returns nothing, without opening a login, when the refresh token expired', async () => {
    validTokens({});
    tokenEndpoint({ error: 'invalid_grant', status: 400 });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('Tokens expired for streamer. Log in again from the panel or with yarn channel:add <broadcaster> <bot>.');
  });

  it('deletes the rejected tokens and tells every listener, so the account stops counting as ready', async () => {
    const listener = vi.fn();
    validTokens({});
    tokenEndpoint({ error: 'invalid_grant', status: 400 });
    const store = auth.createAccountTokenStore(getBootedRepos());
    const unsubscribe = store.onLoginExpired(listener);
    await expect(store.load(BROADCASTER_ACCOUNT)).resolves.toBeUndefined();
    expect(listener).toHaveBeenCalledWith(BROADCASTER_ACCOUNT);
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toBeUndefined();

    unsubscribe();
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'user-a', refresh_token: 'user-a-r' });
    await expect(store.load(BROADCASTER_ACCOUNT)).resolves.toBeUndefined();
    expect(listener).toHaveBeenCalledOnce();
  });

  it('tells onLoginExpired when the refresh token expired, but not for other errors', async () => {
    const onLoginExpired = vi.fn();
    validTokens({});
    tokenEndpoint({ error: 'invalid_grant', status: 400 });
    const store = auth.createAccountTokenStore(getBootedRepos(), { onLoginExpired });
    await expect(store.load(BROADCASTER_ACCOUNT)).resolves.toBeUndefined();
    expect(onLoginExpired).toHaveBeenCalledWith(BROADCASTER_ACCOUNT);
    onLoginExpired.mockClear();
    // The rejected tokens were deleted: store them again to see a Twitch failure keep them.
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'user-a', refresh_token: 'user-a-r' });
    tokenEndpoint({ error: 'Internal Server Error', status: 500 });
    await expect(store.load(BROADCASTER_ACCOUNT)).rejects.toThrow();
    expect(onLoginExpired).not.toHaveBeenCalled();
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toMatchObject({ refresh_token: 'user-a-r' });
  });

  it('does not spend the refresh token when Twitch could not say whether the access token is valid', async () => {
    let refreshes = 0;
    network.use(http.post(TOKEN_URL, () => {
      refreshes += 1;
      return HttpResponse.json({ access_token: 'new', refresh_token: 'new-r' });
    }));
    for (const answer of [() => HttpResponse.error(), () => HttpResponse.json({}, { status: 503 })]) {
      network.use(http.get(VALIDATE_URL, answer));
      await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).rejects.toThrow();
    }
    expect(refreshes).toBe(0);
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toMatchObject({ refresh_token: 'user-a-r' });
  });

  it('returns nothing when Twitch rejects the refresh token the way it does (400, Invalid refresh token)', async () => {
    validTokens({});
    tokenEndpoint({ error: 'Bad Request', status: 400, message: 'Invalid refresh token' });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('Tokens expired for streamer. Log in again from the panel or with yarn channel:add <broadcaster> <bot>.');
    tokenEndpoint({ error: 'Unauthorized', status: 401 });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toBeUndefined();
  });

  it('uses the tokens another process stored when the refresh token was already spent', async () => {
    validTokens({ newer: STREAMER });
    network.use(http.post(TOKEN_URL, async () => {
      // Another process (a script) refreshed first: its tokens are stored and ours no longer work.
      await getBootedRepos().tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'newer', refresh_token: 'newer-r' });
      return HttpResponse.json({ status: 400, message: 'Invalid refresh token' }, { status: 400 });
    }));
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'newer', refresh_token: 'newer-r' });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('refreshes tokens that belong to another Twitch app', async () => {
    validTokens({ 'user-a': { ...STREAMER, client_id: 'another-app' }, new: { ...STREAMER, client_id: 'test-client-id' } });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    expect(tokenRequests).toHaveLength(1);
  });

  it('uses the public Twitch app, without secret, on the desktop', async () => {
    vi.stubEnv('DISTRIBUTION', 'desktop');
    vi.resetModules();
    const desktopAuth = await import('@runge-bot/twitch/auth');
    validTokens({ new: STREAMER });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    await expect(desktopAuth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    expect(tokenRequests).toEqual([{ client_id: 'test-public-client-id', grant_type: 'refresh_token', refresh_token: 'user-a-r' }]);

    const url = new URL(desktopAuth.buildLoginUrl(['bits:read'], 'state', desktopAuth.createCodeVerifier()));
    expect(url.searchParams.get('client_id')).toBe('test-public-client-id');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    await desktopAuth.fetchTokens('the-code', 'verifier', 'streamer', ['bits:read']);
    expect(tokenRequests[1]).toMatchObject({ client_id: 'test-public-client-id', code_verifier: 'verifier', grant_type: 'authorization_code' });
    expect(tokenRequests[1]).not.toHaveProperty('client_secret');
  });

  it('rethrows other refresh errors', async () => {
    validTokens({});
    tokenEndpoint({ error: 'server_error', status: 500 });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).rejects.toThrow();
  });
});

describe('revokeAccessToken', () => {
  it('posts the client ID and the token as a form, and says whether Twitch revoked it', async () => {
    const bodies: string[] = [];
    network.use(http.post('https://id.twitch.tv/oauth2/revoke', async ({ request }) => {
      bodies.push(`${request.headers.get('content-type')} ${await request.text()}`);
      return new HttpResponse(null, { status: 200 });
    }));
    await expect(auth.revokeAccessToken('user-a')).resolves.toBe(true);
    expect(bodies).toEqual(['application/x-www-form-urlencoded client_id=test-client-id&token=user-a']);

    network.use(http.post('https://id.twitch.tv/oauth2/revoke', () => HttpResponse.json({ status: 400, message: 'Invalid token' }, { status: 400 })));
    await expect(auth.revokeAccessToken('old')).resolves.toBe(false);
  });
});
