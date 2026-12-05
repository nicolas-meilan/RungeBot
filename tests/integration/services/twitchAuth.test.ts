import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootSchemaOnly, getBootedRepos } from '../../helpers/app';
import { getFreePort, useMockNetwork } from '../../helpers/network';
import logger from '../../../src/utils/logger';
import type { TwitchUser } from '../../../src/domain/accounts';

const system = vi.hoisted(() => ({ openBrowser: vi.fn(), delay: vi.fn() }));
vi.mock('../../../src/utils/system', () => system);

const network = useMockNetwork();

type Auth = typeof import('../../../src/services/twitch/auth');
let auth: Auth;
let loginPort: number;

const VALIDATE_URL = 'https://id.twitch.tv/oauth2/validate';
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const BROADCASTER_SCOPES = ['bits:read', 'channel:manage:broadcast', 'channel:manage:vips', 'channel:read:redemptions', 'channel:read:subscriptions', 'moderator:read:followers'];
const BOT_SCOPES = ['chat:edit', 'chat:read', 'clips:edit', 'moderator:manage:banned_users', 'moderator:read:followers'];
const ALL_SCOPES = [...new Set([...BROADCASTER_SCOPES, ...BOT_SCOPES])].sort();
const STREAMER = { user_id: '1001', login: 'Streamer', scopes: BROADCASTER_SCOPES };
const BOT = { user_id: '2002', login: 'botty', scopes: BOT_SCOPES };

type Identity = { user_id: string; login: string; scopes?: string[] };
type TokenRequest = Record<string, string>;
const tokenRequests: TokenRequest[] = [];

const validTokens = (identities: Record<string, Identity | Record<string, never>>) => network.use(
  http.get(VALIDATE_URL, ({ request }) => {
    const token = request.headers.get('authorization')?.replace('Bearer ', '') ?? '';
    const identity = identities[token];
    return identity ? HttpResponse.json({ ...identity, expires_in: 3600 }) : HttpResponse.json({ status: 401 }, { status: 401 });
  }),
);

const tokenEndpoint = (answer: { access_token: string; refresh_token: string } | { error: string; status: number }) => network.use(
  http.post(TOKEN_URL, ({ request }) => {
    tokenRequests.push(Object.fromEntries(new URL(request.url).searchParams));
    return 'error' in answer
      ? HttpResponse.json({ error: answer.error }, { status: answer.status })
      : HttpResponse.json(answer);
  }),
);

/** Stores tokens for an account, as a finished login does. */
const storeTokens = (identity: Identity, access_token: string) => getBootedRepos().tokens.saveAccountTokens(
  { user_id: identity.user_id, login: identity.login.toLowerCase() },
  { access_token, refresh_token: `${access_token}-r` },
);

const completeLoginInBrowser = async (code: string) => {
  await vi.waitFor(() => expect(system.openBrowser).toHaveBeenCalled());
  const response = await vi.waitFor(() => fetch(`http://127.0.0.1:${loginPort}/callback?code=${code}`));
  expect(await response.text()).toBe('<h1>Success, you can close this window.</h1>');
};

const loginUrl = (call = 0) => new URL(system.openBrowser.mock.calls[call][0] as string);

const createChannel = async (identity: Identity): Promise<TwitchUser> => {
  const user = await storeTokens(identity, `${identity.login.toLowerCase()}-a`);
  await getBootedRepos().channels.ensureChannelSettings(user.id);
  return user;
};

beforeEach(async () => {
  tokenRequests.splice(0);
  system.openBrowser.mockClear();
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
  loginPort = await getFreePort();
  vi.stubEnv('LOGIN_PORT', String(loginPort));
  vi.stubEnv('ENVIRONMENT', 'local');
  await bootSchemaOnly();
  auth = await import('../../../src/services/twitch/auth');
});

describe('getScopesForRoles', () => {
  it('joins the scopes of every role without repeats, in a stable order', () => {
    expect(auth.getScopesForRoles(['broadcaster'])).toEqual(BROADCASTER_SCOPES);
    expect(auth.getScopesForRoles(['bot', 'broadcaster', 'bot'])).toEqual(ALL_SCOPES);
  });
});

describe('ensureBroadcasterLogin', () => {
  it('logs in the account with force_verify and the broadcaster scopes, stores the tokens, and creates the channel', async () => {
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: STREAMER });
    const login = auth.ensureBroadcasterLogin(getBootedRepos(), '@Streamer');
    await completeLoginInBrowser('the-code');
    const broadcaster = await login;

    expect(broadcaster).toMatchObject({ twitchId: '1001', twitchUsername: 'streamer' });
    const url = loginUrl();
    expect(url.origin + url.pathname).toBe('https://id.twitch.tv/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'test-client-id',
      redirect_uri: 'http://localhost/callback',
      response_type: 'code',
      scope: BROADCASTER_SCOPES.join(' '),
      force_verify: 'true',
    });
    expect(tokenRequests[0]).toMatchObject({ grant_type: 'authorization_code', code: 'the-code', redirect_uri: 'http://localhost/callback' });
    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toEqual({ access_token: 'fresh', refresh_token: 'fresh-r' });
    await expect(getBootedRepos().channels.getAccountRoles(broadcaster.id)).resolves.toEqual({ broadcaster: true, bot: false });
  });

  it('does not log in an account whose stored tokens have every scope it needs', async () => {
    await storeTokens(STREAMER, 'stored');
    validTokens({ stored: STREAMER });
    await expect(auth.ensureBroadcasterLogin(getBootedRepos(), 'streamer')).resolves.toMatchObject({ twitchId: '1001' });
    expect(system.openBrowser).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith('streamer is already logged in.');
  });

  it('logs in again when the stored tokens lack a scope', async () => {
    await storeTokens(STREAMER, 'stored');
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ stored: { ...STREAMER, scopes: ['bits:read'] }, fresh: STREAMER });
    const login = auth.ensureBroadcasterLogin(getBootedRepos(), 'streamer');
    await completeLoginInBrowser('code');
    await login;
    expect(logger.info).toHaveBeenCalledWith(`streamer has to log in again to grant: ${BROADCASTER_SCOPES.slice(1).join(', ')}.`);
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
    const login = auth.ensureBroadcasterLogin(getBootedRepos(), 'streamer');
    await completeLoginInBrowser('code');
    await login;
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
    const login = expect(auth.ensureBroadcasterLogin(getBootedRepos(), 'streamer')).rejects.toThrow(message);
    await completeLoginInBrowser('code');
    await login;
    await expect(getBootedRepos().users.getUserByUsername('streamer')).resolves.toBeUndefined();
    await expect(getBootedRepos().users.getUserByUsername('otro')).resolves.toBeUndefined();
  });

  it('stores nothing when the username now belongs to another Twitch account', async () => {
    await getBootedRepos().users.ensureUser('1001', 'streamer');
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: { ...STREAMER, user_id: '5' } });
    const login = expect(auth.ensureBroadcasterLogin(getBootedRepos(), 'streamer'))
      .rejects.toThrow('"streamer" now belongs to another Twitch account than the stored one.');
    await completeLoginInBrowser('code');
    await login;
    await expect(getBootedRepos().tokens.loadAccountTokens('5')).resolves.toBeUndefined();
  });

  it('rejects an invalid username before opening a login', async () => {
    await expect(auth.ensureBroadcasterLogin(getBootedRepos(), 'no valid')).rejects.toThrow('"no valid" is not a valid Twitch username.');
    expect(system.openBrowser).not.toHaveBeenCalled();
  });

  it('prints the login URL instead of opening the browser outside local environments', async () => {
    vi.stubEnv('ENVIRONMENT', 'production');
    vi.resetModules();
    auth = await import('../../../src/services/twitch/auth');
    tokenEndpoint({ error: 'bad', status: 400 });
    const login = expect(auth.ensureBroadcasterLogin(getBootedRepos(), 'streamer')).rejects.toThrow('Error fetching tokens');
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Please open the following URL in your browser and log in as streamer:'));
    expect(system.openBrowser).not.toHaveBeenCalled();
    await vi.waitFor(() => fetch(`http://127.0.0.1:${loginPort}/?code=c`));
    await login;
  });

  it('ignores requests to the login server without a code', async () => {
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: STREAMER });
    const login = auth.ensureBroadcasterLogin(getBootedRepos(), 'streamer');
    await vi.waitFor(() => expect(system.openBrowser).toHaveBeenCalled());
    const controller = new AbortController();
    const pending = vi.waitFor(() => fetch(`http://127.0.0.1:${loginPort}/favicon.ico`, { signal: controller.signal }).catch((error: unknown) => {
      if ((error as Error).name !== 'AbortError') throw error;
    }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    controller.abort();
    await pending;
    await completeLoginInBrowser('code');
    await expect(login).resolves.toMatchObject({ twitchId: '1001' });
  });

  it('asks the bot of another channel for the scopes of both roles', async () => {
    const other = await createChannel({ user_id: '3003', login: 'other', scopes: BROADCASTER_SCOPES });
    const bot = await storeTokens(BOT, 'bot-a');
    await getBootedRepos().channels.assignBotToChannel(other.id, await getBootedRepos().channels.ensureBot(bot.id));
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ 'bot-a': BOT, fresh: { ...BOT, scopes: ALL_SCOPES } });
    const login = auth.ensureBroadcasterLogin(getBootedRepos(), 'botty');
    await completeLoginInBrowser('code');
    await login;
    expect(loginUrl().searchParams.get('scope')).toBe(ALL_SCOPES.join(' '));
    await expect(getBootedRepos().channels.getAccountRoles(bot.id)).resolves.toEqual({ broadcaster: true, bot: true });
  });
});

describe('ensureBotLogin', () => {
  it('logs in the bot with the bot scopes and assigns it to the channel', async () => {
    const broadcaster = await createChannel(STREAMER);
    tokenEndpoint({ access_token: 'bot-fresh', refresh_token: 'bot-fresh-r' });
    validTokens({ 'bot-fresh': BOT });
    const login = auth.ensureBotLogin(getBootedRepos(), broadcaster, 'botty');
    await completeLoginInBrowser('bot-code');
    await expect(login).resolves.toMatchObject({ twitchId: '2002', twitchUsername: 'botty' });
    expect(loginUrl().searchParams.get('scope')).toBe(BOT_SCOPES.join(' '));
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchId: '2002' });
  });

  it('only assigns a bot that is already logged in for another channel', async () => {
    const other = await createChannel({ user_id: '3003', login: 'other', scopes: BROADCASTER_SCOPES });
    const bot = await storeTokens(BOT, 'bot-a');
    await getBootedRepos().channels.assignBotToChannel(other.id, await getBootedRepos().channels.ensureBot(bot.id));
    const broadcaster = await createChannel(STREAMER);
    validTokens({ 'bot-a': BOT });
    await auth.ensureBotLogin(getBootedRepos(), broadcaster, 'botty');
    expect(system.openBrowser).not.toHaveBeenCalled();
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchId: '2002' });
    await expect(getBootedRepos().channels.getChannelBot('other')).resolves.toMatchObject({ twitchId: '2002' });
  });

  it('lets the broadcaster be their own bot, with the scopes of both roles', async () => {
    const broadcaster = await createChannel(STREAMER);
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ 'streamer-a': STREAMER, fresh: { ...STREAMER, scopes: ALL_SCOPES } });
    const login = auth.ensureBotLogin(getBootedRepos(), broadcaster, 'streamer');
    await completeLoginInBrowser('code');
    await expect(login).resolves.toMatchObject({ twitchId: '1001' });
    expect(logger.info).toHaveBeenCalledWith('streamer has to log in again to grant: chat:edit, chat:read, clips:edit, moderator:manage:banned_users.');
    expect(loginUrl().searchParams.get('scope')).toBe(ALL_SCOPES.join(' '));
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchId: '1001' });
    await expect(getBootedRepos().channels.getAccountRoles(broadcaster.id)).resolves.toEqual({ broadcaster: true, bot: true });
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
    expect(system.openBrowser).not.toHaveBeenCalled();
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
    expect(system.openBrowser).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith('Tokens expired for streamer. Log in again with yarn channel:add <broadcaster> <bot>.');
  });

  it('rethrows other refresh errors', async () => {
    validTokens({});
    tokenEndpoint({ error: 'server_error', status: 500 });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).rejects.toThrow();
  });
});
