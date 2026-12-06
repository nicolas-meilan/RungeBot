import http from 'http';
import { http as mswHttp, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@twitch-bot/core/utils/logger';
import { bootSchemaOnly, getBootedRepos } from '../../helpers/app';
import { getFreePort, useMockNetwork } from '../../helpers/network';

const browser = vi.hoisted(() => ({ openBrowser: vi.fn() }));
vi.mock('@twitch-bot/twitch/browser', () => browser);

const network = useMockNetwork();
type AccountLogin = typeof import('../../../apps/cli/src/accountLogin');
let accountLogin: AccountLogin;
let port: number;
let session: Awaited<ReturnType<AccountLogin['openLoginSession']>> | undefined;
const servers: http.Server[] = [];

const STREAMER = { user_id: '1001', login: 'streamer', scopes: ['bits:read', 'channel:manage:broadcast', 'channel:manage:vips', 'channel:read:redemptions', 'channel:read:subscriptions', 'moderator:read:followers'] };

const twitchAnswers = (identity: typeof STREAMER) => network.use(
  mswHttp.post('https://id.twitch.tv/oauth2/token', () => HttpResponse.json({ access_token: 'fresh', refresh_token: 'fresh-r' })),
  mswHttp.get('https://id.twitch.tv/oauth2/validate', () => HttpResponse.json({ ...identity, expires_in: 3600 })),
);

/** A fake server on PORT: answers /health and the login routes with what `routes` returns. */
const fakeServer = (routes: (method: string, path: string, body: string) => { status: number; body?: unknown }) => new Promise<void>((resolve) => {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const answer = routes(req.method ?? 'GET', req.url ?? '/', body);
      res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(answer.body === undefined ? '' : JSON.stringify(answer.body));
    });
  });
  servers.push(server);
  server.listen(port, '127.0.0.1', () => resolve());
});

const openedUrl = () => vi.waitFor(() => {
  expect(browser.openBrowser).toHaveBeenCalled();
  return new URL(browser.openBrowser.mock.calls.at(-1)![0] as string);
});

beforeEach(async () => {
  port = await getFreePort();
  vi.stubEnv('PORT', String(port));
  vi.stubEnv('ENVIRONMENT', 'local');
  browser.openBrowser.mockReset();
  vi.mocked(logger.info).mockClear();
  await bootSchemaOnly();
  accountLogin = await import('../../../apps/cli/src/accountLogin');
});

afterEach(async () => {
  await session?.close();
  session = undefined;
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); })));
});

describe('a script without the server running', () => {
  it('receives the redirect itself on PORT while a login is pending', async () => {
    twitchAnswers(STREAMER);
    session = await accountLogin.openLoginSession(getBootedRepos());
    expect(session.throughServer).toBe(false);
    const login = session.ensureBroadcaster('streamer');
    const url = await openedUrl();
    expect(url.searchParams.get('redirect_uri')).toBe(`http://localhost:${port}/auth/twitch/callback`);
    const response = await fetch(`http://127.0.0.1:${port}/auth/twitch/callback?code=code&state=${url.searchParams.get('state')}`);
    expect(response.status).toBe(200);
    await expect(login).resolves.toMatchObject({ account: { twitchId: '1001' }, channelReady: false });

    await session.close();
    session = undefined;
    await expect(fetch(`http://127.0.0.1:${port}/auth/twitch/callback`)).rejects.toThrow();
  });

  it('opens no server or browser for an account that is already logged in', async () => {
    const user = await getBootedRepos().tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'stored', refresh_token: 'r' });
    await getBootedRepos().channels.ensureChannelSettings(user.id);
    network.use(mswHttp.get('https://id.twitch.tv/oauth2/validate', () => HttpResponse.json({ ...STREAMER, expires_in: 3600 })));
    session = await accountLogin.openLoginSession(getBootedRepos());
    await expect(session.ensureBroadcaster('streamer')).resolves.toMatchObject({ account: { twitchId: '1001' } });
    expect(browser.openBrowser).not.toHaveBeenCalled();
    await fakeServer(() => ({ status: 404 }));
  });

  it('prints the login URL outside local environments', async () => {
    vi.stubEnv('ENVIRONMENT', 'production');
    vi.resetModules();
    accountLogin = await import('../../../apps/cli/src/accountLogin');
    session = await accountLogin.openLoginSession(getBootedRepos());
    void session.ensureBroadcaster('streamer').catch(() => undefined);
    await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Please open the following URL in your browser and log in as streamer:'));
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/id\.twitch\.tv\/oauth2\/authorize\?/));
    expect(browser.openBrowser).not.toHaveBeenCalled();
  });

  it('fails when another program has the port', async () => {
    await fakeServer(() => ({ status: 404 }));
    session = await accountLogin.openLoginSession(getBootedRepos());
    expect(session.throughServer).toBe(false);
    await expect(session.ensureBroadcaster('streamer')).rejects.toThrow(
      `Port ${port} is taken by another program, so the login redirect cannot be received. Free it or change PORT.`,
    );
  });
});

describe('a script with the server running', () => {
  const requests: { method: string; path: string; body: string }[] = [];
  let statuses: { status: number; body?: unknown }[];

  beforeEach(async () => {
    requests.splice(0);
    statuses = [];
    await fakeServer((method, path, body) => {
      requests.push({ method, path, body });
      if (path === '/health') return { status: 200, body: { status: 'ok' } };
      if (method === 'POST') {
        const { username } = JSON.parse(body) as { username: string };
        return username === 'listo'
          ? { status: 200, body: { status: 'ready', account: { twitchUsername: 'listo' }, channel: {}, channelReady: true } }
          : username === 'mal'
            ? { status: 400, body: { message: 'mal is not a valid Twitch username.' } }
            : { status: 200, body: { status: 'pending', id: 'abc', url: 'https://id.twitch.tv/oauth2/authorize?state=abc' } };
      }
      return statuses.shift() ?? { status: 200, body: { status: 'pending', url: 'x' } };
    });
    session = await accountLogin.openLoginSession(getBootedRepos());
  });

  it('starts the login on the server and waits until it finishes', async () => {
    expect(session!.throughServer).toBe(true);
    statuses = [
      { status: 200, body: { status: 'pending', url: 'x' } },
      { status: 200, body: { status: 'done', account: { twitchUsername: 'botty' }, channel: { twitchUsername: 'streamer' }, channelReady: true } },
    ];
    const broadcaster = { id: 1, twitchId: '1001', username: 'streamer', twitchUsername: 'streamer' };
    await expect(session!.ensureBot(broadcaster, 'botty')).resolves.toMatchObject({ account: { twitchUsername: 'botty' }, channelReady: true });
    expect(browser.openBrowser).toHaveBeenCalledWith('https://id.twitch.tv/oauth2/authorize?state=abc');
    expect(requests.filter(({ path }) => path !== '/health')).toEqual([
      { method: 'POST', path: '/auth/twitch/logins', body: JSON.stringify({ role: 'bot', username: 'botty', channel: 'streamer' }) },
      { method: 'GET', path: '/auth/twitch/logins/abc', body: '' },
      { method: 'GET', path: '/auth/twitch/logins/abc', body: '' },
    ]);
  });

  it('does not open the browser for an account the server says is ready', async () => {
    await expect(session!.ensureBroadcaster('listo')).resolves.toMatchObject({ account: { twitchUsername: 'listo' } });
    expect(browser.openBrowser).not.toHaveBeenCalled();
  });

  it.each([
    ['the server rejects the login', 'mal', [], 'mal is not a valid Twitch username.'],
    ['the login fails', 'streamer', [{ status: 200, body: { status: 'failed', error: 'Twitch authorized "otro", not "streamer".' } }], 'Twitch authorized "otro", not "streamer".'],
    ['the login expires', 'streamer', [{ status: 404, body: { message: 'gone' } }], 'The login of streamer expired. Start it again.'],
    ['the server answers an error', 'streamer', [{ status: 500 }], 'The server answered 500.'],
  ])('fails when %s', async (_case, username, answers, message) => {
    statuses = answers;
    await expect(session!.ensureBroadcaster(username)).rejects.toThrow(message);
  });
});
