import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootSchemaOnly, getBootedRepos } from '../../helpers/app';
import { getFreePort, useMockNetwork } from '../../helpers/network';
import logger from '../../../src/utils/logger';

const system = vi.hoisted(() => ({ openBrowser: vi.fn(), delay: vi.fn() }));
vi.mock('../../../src/utils/system', () => system);

const network = useMockNetwork();

type Auth = typeof import('../../../src/services/twitch/auth');
type TokensDb = import('../../../src/db/repositories').Repositories['tokens'];
let auth: Auth;
let tokensDb: TokensDb;
let loginPort: number;

const VALIDATE_URL = 'https://id.twitch.tv/oauth2/validate';
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const STREAMER = { user_id: '1001', login: 'Streamer' };
const BOT = { user_id: '2002', login: 'botty' };

type TokenRequest = Record<string, string>;
const tokenRequests: TokenRequest[] = [];

const validTokens = (identities: Record<string, { user_id: string; login: string } | Record<string, never>>) => network.use(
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

beforeEach(async () => {
  tokenRequests.splice(0);
  system.openBrowser.mockClear();
  vi.mocked(logger.info).mockClear();
  loginPort = await getFreePort();
  vi.stubEnv('LOGIN_PORT', String(loginPort));
  vi.stubEnv('ENVIRONMENT', 'local');
  await bootSchemaOnly();
  // The broadcaster logs in before the bot, so the bot can be assigned to their channel.
  const { ensureUser } = getBootedRepos().users;
  await ensureUser(STREAMER.user_id, STREAMER.login);
  auth = await import('../../../src/services/twitch/auth');
  tokensDb = getBootedRepos().tokens;
});

/** The Twitch account of a stored user, as the logins write it. */
const storedAccount = (user: { twitchId: string; twitchUsername: string } | undefined) => (
  user && { twitchId: user.twitchId, twitchUsername: user.twitchUsername }
);
const storedBroadcaster = async () => storedAccount(await getBootedRepos().users.getUserByUsername('streamer'));
const storedBot = async () => storedAccount(await getBootedRepos().channels.getChannelBot('streamer'));

const completeLoginInBrowser = async (code: string) => {
  await vi.waitFor(() => expect(system.openBrowser).toHaveBeenCalled());
  const response = await vi.waitFor(() => fetch(`http://127.0.0.1:${loginPort}/callback?code=${code}`));
  expect(await response.text()).toBe('<h1>Success, you can close this window.</h1>');
};

describe('stored tokens', () => {
  it('returns valid bot tokens without asking Twitch for new ones', async () => {
    await tokensDb.saveTokens('BOT_USER', { access_token: 'bot-a', refresh_token: 'bot-r' }, BOT);
    validTokens({ 'bot-a': { user_id: '2002', login: 'botty' } });
    await expect(auth.getBotTokens(getBootedRepos())).resolves.toEqual({ access_token: 'bot-a', refresh_token: 'bot-r' });
    expect(tokenRequests).toEqual([]);
    expect(await storedBot()).toEqual({ twitchId: '2002', twitchUsername: 'botty' });
  });

  it('returns valid broadcaster tokens and publishes the account id', async () => {
    await tokensDb.saveTokens('streamer', { access_token: 'user-a', refresh_token: 'user-r' }, { user_id: '1001', login: 'streamer' });
    validTokens({ 'user-a': STREAMER });
    await expect(auth.getBroadcastTokens(getBootedRepos())).resolves.toMatchObject({ access_token: 'user-a', refresh_token: 'user-r' });
    expect(await storedBroadcaster()).toEqual({ twitchId: '1001', twitchUsername: 'streamer' });
  });

  it('rejects broadcaster tokens that belong to another account', async () => {
    await tokensDb.saveTokens('streamer', { access_token: 'user-a', refresh_token: 'user-r' }, { user_id: '1001', login: 'streamer' });
    validTokens({ 'user-a': { user_id: '9', login: 'otro' } });
    await expect(auth.getBroadcastTokens(getBootedRepos())).rejects.toThrow('The token belongs to "otro", not "streamer".');
  });

  it('treats an incomplete identity as an invalid token', async () => {
    await tokensDb.saveTokens('BOT_USER', { access_token: 'bot-a', refresh_token: 'bot-r' }, BOT);
    validTokens({ 'bot-a': {}, 'bot-b': { user_id: '2002', login: 'botty' } });
    tokenEndpoint({ access_token: 'bot-b', refresh_token: 'bot-r2' });
    await expect(auth.getBotTokens(getBootedRepos())).resolves.toEqual({ access_token: 'bot-b', refresh_token: 'bot-r2' });
  });
});

describe('refresh', () => {
  it('refreshes invalid bot tokens and stores the new ones with the bot identity', async () => {
    await tokensDb.saveTokens('BOT_USER', { access_token: 'old', refresh_token: 'old-r' }, BOT);
    validTokens({ new: { user_id: '2002', login: 'Botty_Renamed' } });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    await expect(auth.getBotTokens(getBootedRepos())).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    expect(tokenRequests).toEqual([{
      client_id: 'test-client-id', client_secret: 'test-client-secret', grant_type: 'refresh_token', refresh_token: 'old-r',
    }]);
    await expect(tokensDb.loadTokens('BOT_USER')).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    const { getChannelBot } = getBootedRepos().channels;
    await expect(getChannelBot('streamer')).resolves.toEqual({
      id: expect.any(Number), twitchId: '2002', username: 'botty_renamed', twitchUsername: 'botty_renamed',
    });
    expect((await storedBot())?.twitchUsername).toBe('botty_renamed');
  });

  it('validates refreshed broadcaster tokens before storing them', async () => {
    await tokensDb.saveTokens('streamer', { access_token: 'old', refresh_token: 'old-r' }, { user_id: '1001', login: 'streamer' });
    validTokens({ new: STREAMER });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    await expect(auth.refreshBroadcastTokens(getBootedRepos(), 'old-r')).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    await expect(tokensDb.loadTokens('streamer')).resolves.toMatchObject({ access_token: 'new' });
    expect(await storedBroadcaster()).toEqual({ twitchId: '1001', twitchUsername: 'streamer' });
  });

  it('refuses refreshed broadcaster tokens for another account or that cannot be validated', async () => {
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    validTokens({ new: { user_id: '9', login: 'otro' } });
    await expect(auth.refreshBroadcastTokens(getBootedRepos(), 'r')).rejects.toThrow('The authorized Twitch account "otro" does not match "streamer".');
    validTokens({});
    await expect(auth.refreshBroadcastTokens(getBootedRepos(), 'r')).rejects.toThrow('The access token for streamer could not be validated.');
    await expect(tokensDb.loadTokens('streamer')).resolves.toBeUndefined();
  });

  it('refreshes bot tokens on demand', async () => {
    tokenEndpoint({ access_token: 'n', refresh_token: 'nr' });
    validTokens({ n: BOT });
    await expect(auth.refreshBotTokens(getBootedRepos(), 'r')).resolves.toEqual({ access_token: 'n', refresh_token: 'nr' });
  });

  it('gives up without login when the refresh token expired and login must be avoided', async () => {
    await tokensDb.saveTokens('BOT_USER', { access_token: 'old', refresh_token: 'old-r' }, BOT);
    validTokens({});
    tokenEndpoint({ error: 'invalid_grant', status: 400 });
    await expect(auth.getBotTokens(getBootedRepos(), { avoidLogin: true })).resolves.toBeUndefined();
    expect(logger.info).toHaveBeenCalledWith('Tokens expired for BOT_USER.');
    expect(system.openBrowser).not.toHaveBeenCalled();
  });

  it('rethrows other refresh errors', async () => {
    await tokensDb.saveTokens('BOT_USER', { access_token: 'old', refresh_token: 'old-r' }, BOT);
    validTokens({});
    tokenEndpoint({ error: 'server_error', status: 500 });
    await expect(auth.getBotTokens(getBootedRepos())).rejects.toMatchObject({ response: { status: 500 } });
  });
});

describe('login', () => {
  it('returns undefined without stored tokens when login must be avoided', async () => {
    await expect(auth.getBroadcastTokens(getBootedRepos(), { avoidLogin: true })).resolves.toBeUndefined();
    await expect(auth.getBotTokens(getBootedRepos(), { avoidLogin: true })).resolves.toBeUndefined();
  });

  it('opens the browser, waits for the redirect code, and stores the new broadcaster tokens', async () => {
    tokenEndpoint({ access_token: 'fresh', refresh_token: 'fresh-r' });
    validTokens({ fresh: STREAMER });
    const tokens = auth.getBroadcastTokens(getBootedRepos());
    await completeLoginInBrowser('the-code');
    await expect(tokens).resolves.toEqual({ access_token: 'fresh', refresh_token: 'fresh-r' });

    const loginUrl = new URL(system.openBrowser.mock.calls[0][0] as string);
    expect(loginUrl.origin + loginUrl.pathname).toBe('https://id.twitch.tv/oauth2/authorize');
    expect(Object.fromEntries(loginUrl.searchParams)).toEqual({
      client_id: 'test-client-id',
      redirect_uri: 'http://localhost/callback',
      response_type: 'code',
      scope: 'channel:manage:broadcast moderator:read:followers channel:read:subscriptions bits:read channel:read:redemptions channel:manage:vips',
    });
    expect(tokenRequests[0]).toMatchObject({ grant_type: 'authorization_code', code: 'the-code', redirect_uri: 'http://localhost/callback' });
    await expect(tokensDb.loadTokens('streamer')).resolves.toMatchObject({ access_token: 'fresh' });
    expect(await storedBroadcaster()).toEqual({ twitchId: '1001', twitchUsername: 'streamer' });
  });

  it('logs in again when the stored refresh token expired', async () => {
    await tokensDb.saveTokens('BOT_USER', { access_token: 'old', refresh_token: 'old-r' }, BOT);
    validTokens({});
    let calls = 0;
    network.use(http.post(TOKEN_URL, () => {
      calls += 1;
      return calls === 1
        ? HttpResponse.json({ error: 'invalid_grant' }, { status: 400 })
        : HttpResponse.json({ access_token: 'bot-new', refresh_token: 'bot-new-r' });
    }));
    validTokens({ 'bot-new': BOT });
    const tokens = auth.getBotTokens(getBootedRepos());
    await completeLoginInBrowser('bot-code');
    await expect(tokens).resolves.toEqual({ access_token: 'bot-new', refresh_token: 'bot-new-r' });
    expect(new URL(system.openBrowser.mock.calls[0][0] as string).searchParams.get('scope'))
      .toBe('chat:read chat:edit clips:edit moderator:read:followers moderator:manage:banned_users');
  });

  it('prints the login URL instead of opening the browser outside local environments', async () => {
    vi.stubEnv('ENVIRONMENT', 'production');
    vi.resetModules();
    auth = await import('../../../src/services/twitch/auth');
    tokenEndpoint({ error: 'bad', status: 400 });
    const tokens = expect(auth.getBotTokens(getBootedRepos())).rejects.toThrow('Error fetching tokens');
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Please open the following URL in your browser to authorize the BOT_USER:'));
    expect(system.openBrowser).not.toHaveBeenCalled();
    await vi.waitFor(() => fetch(`http://127.0.0.1:${loginPort}/?code=c`));
    await tokens;
  });

  it('ignores requests to the login server without a code', async () => {
    tokenEndpoint({ access_token: 'b', refresh_token: 'br' });
    validTokens({ b: BOT });
    const tokens = auth.getBotTokens(getBootedRepos());
    await vi.waitFor(() => expect(system.openBrowser).toHaveBeenCalled());
    const controller = new AbortController();
    const pending = vi.waitFor(() => fetch(`http://127.0.0.1:${loginPort}/favicon.ico`, { signal: controller.signal }).catch((error: unknown) => {
      if ((error as Error).name !== 'AbortError') throw error;
    }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    controller.abort();
    await pending;
    await completeLoginInBrowser('code');
    await expect(tokens).resolves.toEqual({ access_token: 'b', refresh_token: 'br' });
  });
});

describe('initializeBroadcastSession', () => {
  it('loads the broadcaster session and requires its account id', async () => {
    await tokensDb.saveTokens('streamer', { access_token: 'a', refresh_token: 'r' }, { user_id: '1001', login: 'streamer' });
    validTokens({ a: STREAMER });
    await expect(auth.initializeBroadcastSession(getBootedRepos())).resolves.toBeUndefined();
  });

  it('loads the bot session and keeps the bot account stored with its tokens', async () => {
    await tokensDb.saveTokens('BOT_USER', { access_token: 'bot-a', refresh_token: 'bot-r' }, BOT);
    validTokens({ 'bot-a': BOT });
    await expect(auth.initializeBotSession(getBootedRepos())).resolves.toBeUndefined();
    expect(await storedBot()).toEqual({ twitchId: '2002', twitchUsername: 'botty' });
  });

  it('fails without a broadcaster username', async () => {
    const activeChannel = await import('../../../src/config/activeChannel');
    vi.spyOn(activeChannel, 'getBroadcasterUsername').mockReturnValue('');
    await expect(auth.initializeBroadcastSession(getBootedRepos())).rejects.toThrow('Pass the Twitch username to the start command.');
    await expect(auth.getBroadcastTokens(getBootedRepos())).rejects.toThrow('A broadcaster username is required to load user tokens.');
  });
});

describe('getAccountTokens', () => {
  const BROADCASTER_ACCOUNT = { twitchId: '1001', twitchUsername: 'streamer' };

  beforeEach(async () => {
    await tokensDb.saveTokens('streamer', { access_token: 'user-a', refresh_token: 'user-r' }, { user_id: '1001', login: 'streamer' });
  });

  it('returns the valid tokens of the account without a login or a refresh', async () => {
    validTokens({ 'user-a': STREAMER });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'user-a', refresh_token: 'user-r' });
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

  it('refreshes expired tokens and stores them, updating the login', async () => {
    validTokens({ new: { user_id: '1001', login: 'Streamer_Renamed' } });
    tokenEndpoint({ access_token: 'new', refresh_token: 'new-r' });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).resolves.toEqual({ access_token: 'new', refresh_token: 'new-r' });
    expect(tokenRequests).toEqual([{
      client_id: 'test-client-id', client_secret: 'test-client-secret', grant_type: 'refresh_token', refresh_token: 'user-r',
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
    expect(logger.error).toHaveBeenCalledWith('Tokens expired for streamer. Log in again with yarn start <broadcaster-username>.');
  });

  it('rethrows other refresh errors', async () => {
    validTokens({});
    tokenEndpoint({ error: 'server_error', status: 500 });
    await expect(auth.getAccountTokens(getBootedRepos(), BROADCASTER_ACCOUNT)).rejects.toThrow();
  });
});

