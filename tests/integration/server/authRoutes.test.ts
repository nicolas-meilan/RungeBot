import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@runge-bot/core/utils/logger';
import { bootSchemaOnly, getBootedRepos } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import type { RunningApplication } from '../../../apps/server/src/index';

const network = useMockNetwork();

const supervisor = vi.hoisted(() => ({
  channelNames: [] as string[],
  start: async () => undefined,
  stop: async () => undefined,
  startChannel: vi.fn<(channelId: number) => Promise<void>>(async () => undefined),
}));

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
const STREAMER = { user_id: '1001', login: 'streamer', scopes: BROADCASTER_SCOPES };
const BOT = { user_id: '2002', login: 'botty', scopes: BOT_SCOPES };

let application: RunningApplication | undefined;
let url: string;

/** Twitch answers each code with the tokens of one identity. */
const twitch = (identities: Record<string, typeof STREAMER>) => network.use(
  http.post('https://id.twitch.tv/oauth2/token', ({ request }) => {
    const code = new URL(request.url).searchParams.get('code') ?? '';
    return HttpResponse.json({ access_token: `${code}-a`, refresh_token: `${code}-r` });
  }),
  http.get('https://id.twitch.tv/oauth2/validate', ({ request }) => {
    const code = request.headers.get('authorization')?.replace('Bearer ', '').replace(/-a$/, '') ?? '';
    const identity = identities[code];
    return identity ? HttpResponse.json({ ...identity, expires_in: 3600 }) : HttpResponse.json({ status: 401 }, { status: 401 });
  }),
);

const start = async (mode: 'all' | 'api' = 'all') => {
  vi.stubEnv('SERVER_MODE', mode);
  // The boot already read the configuration: read it again with this mode.
  vi.resetModules();
  const { startApplication } = await import('../../../apps/server/src/index');
  application = await startApplication(getBootedRepos());
  url = application.url!.replace('localhost', '127.0.0.1');
};

/** Opens the login page like a browser and returns the state Twitch would send back. */
const browserLogin = async (query: string): Promise<string> => {
  const response = await fetch(`${url}/auth/twitch/login?${query}`, { redirect: 'manual' });
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get('location')!);
  expect(location.origin + location.pathname).toBe('https://id.twitch.tv/oauth2/authorize');
  expect(location.searchParams.get('force_verify')).toBe('true');
  return location.searchParams.get('state')!;
};

const callback = async (query: string) => {
  const response = await fetch(`${url}/auth/twitch/callback?${query}`);
  return { status: response.status, type: response.headers.get('content-type'), html: await response.text() };
};

/** Where the callback sends the browser back to. */
const redirectOf = async (query: string): Promise<string | undefined> => {
  const response = await fetch(`${url}/auth/twitch/callback?${query}`, { redirect: 'manual' });
  expect(response.status).toBe(302);
  return response.headers.get('location') ?? undefined;
};

const postLogin = async (body: unknown) => {
  const response = await fetch(`${url}/auth/twitch/logins`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
};

const loginStatus = async (id: string) => {
  const response = await fetch(`${url}/auth/twitch/logins/${id}`);
  return { status: response.status, body: await response.json() as Record<string, unknown> };
};

beforeEach(async () => {
  vi.stubEnv('PORT', '0');
  supervisor.startChannel.mockClear();
  vi.mocked(logger.warn).mockClear();
  await bootSchemaOnly();
  await getBootedRepos().chatCommands.initializeChatCommandRuntime();
  vi.doMock('../../../apps/server/src/runtime/botSupervisor', () => ({ BotSupervisor: { load: async () => supervisor } }));
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

describe('Twitch login routes', () => {
  it('adds a channel from the browser and starts it once its bot logs in', async () => {
    twitch({ 'streamer-code': STREAMER, 'bot-code': BOT });
    await start();

    const broadcasterState = await browserLogin('role=broadcaster&username=Streamer');
    const first = await callback(`code=streamer-code&state=${broadcasterState}`);
    expect(first).toMatchObject({ status: 200, type: 'text/html; charset=utf-8' });
    expect(first.html).toContain('streamer is logged in for the channel streamer. Log in its bot to finish.');
    expect(supervisor.startChannel).not.toHaveBeenCalled();

    const botState = await browserLogin('role=bot&username=botty&channel=streamer');
    const second = await callback(`code=bot-code&state=${botState}`);
    expect(second.html).toContain('botty is logged in for the channel streamer. The channel is ready.');
    const broadcaster = await getBootedRepos().users.getUserByTwitchUsername('streamer');
    await vi.waitFor(() => expect(supervisor.startChannel).toHaveBeenCalledWith(broadcaster!.id));
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchId: '2002' });
  });

  it('brings the panel back to returnTo after each login, and starts the channel once its bot logs in', async () => {
    twitch({ 'streamer-code': STREAMER, 'bot-code': BOT });
    await start();

    const broadcasterState = await browserLogin('role=broadcaster&username=streamer&returnTo=%2Fsetup');
    await expect(redirectOf(`code=streamer-code&state=${broadcasterState}`)).resolves.toBe('/setup');
    expect(supervisor.startChannel).not.toHaveBeenCalled();

    const botState = await browserLogin(`role=bot&username=botty&channel=streamer&returnTo=${encodeURIComponent('/channels/1?loginError=old#x')}`);
    await expect(redirectOf(`code=bot-code&state=${botState}`)).resolves.toBe('/channels/1#x');
    const broadcaster = await getBootedRepos().users.getUserByTwitchUsername('streamer');
    await vi.waitFor(() => expect(supervisor.startChannel).toHaveBeenCalledWith(broadcaster!.id));
  });

  it('brings the panel back with the reason when a login fails', async () => {
    twitch({ code: { ...BOT, login: 'otro' } });
    await start();
    const failedWith = (location: string | undefined) => new URL(location!, 'http://x').searchParams.get('loginError');

    const wrong = await browserLogin('role=broadcaster&username=streamer&returnTo=%2Fsetup');
    expect(failedWith(await redirectOf(`code=code&state=${wrong}`))).toBe('Twitch authorized "otro", not "streamer". Log in to Twitch as streamer and try again.');

    const denied = await browserLogin('role=broadcaster&username=streamer&returnTo=%2Fsetup');
    expect(failedWith(await redirectOf(`error=access_denied&state=${denied}`)))
      .toBe('Twitch did not authorize the login of streamer: access_denied.');

    const notStarted = await fetch(`${url}/auth/twitch/login?role=bot&username=botty&returnTo=%2Fsetup`, { redirect: 'manual' });
    expect(notStarted.status).toBe(302);
    expect(failedWith(notStarted.headers.get('location')!)).toBe("A bot login needs the channel (the broadcaster's username) it is for.");
    await expect(getBootedRepos().users.getUserByTwitchUsername('streamer')).resolves.toBeUndefined();
  });

  it('never sends the browser to another site after a login', async () => {
    twitch({ 'streamer-code': STREAMER });
    await start();
    const state = await browserLogin(`role=broadcaster&username=streamer&returnTo=${encodeURIComponent('//evil.test')}`);
    const page = await fetch(`${url}/auth/twitch/callback?code=streamer-code&state=${state}`, { redirect: 'manual' });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('streamer is logged in for the channel streamer.');
  });

  it('always sends the browser to Twitch, even for an account that is already logged in', async () => {
    await getBootedRepos().tokens.saveAccountTokens(STREAMER, { access_token: 'stored-a', refresh_token: 'r' });
    twitch({ stored: STREAMER });
    await start();
    await browserLogin('role=broadcaster&username=streamer');
  });

  it.each([
    ['another account authorized it', { ...BOT, login: 'otro' }, 'Twitch authorized &quot;otro&quot;, not &quot;streamer&quot;.'],
    ['a scope is missing', { ...STREAMER, scopes: BROADCASTER_SCOPES.slice(1) }, 'The login of streamer did not grant: bits:read.'],
  ])('stores nothing when %s', async (_case, identity, message) => {
    twitch({ code: identity });
    await start();
    const state = await browserLogin('role=broadcaster&username=streamer');
    const page = await callback(`code=code&state=${state}`);
    expect(page.status).toBe(400);
    expect(page.html).toContain(message);
    await expect(getBootedRepos().users.getUserByTwitchUsername('streamer')).resolves.toBeUndefined();
    expect(supervisor.startChannel).not.toHaveBeenCalled();
  });

  it('answers a callback with an unknown state, without a code, or with an error from Twitch', async () => {
    await start();
    await expect(redirectOf('code=code&state=nope')).resolves.toBe('/?loginError=This+login+is+unknown+or+expired.+Start+it+again.');
    const state = await browserLogin('role=broadcaster&username=streamer');
    const denied = await callback(`error=access_denied&error_description=The+user+denied+you+access&state=${state}`);
    expect(denied.status).toBe(400);
    expect(denied.html).toContain('Twitch did not authorize the login of streamer: The user denied you access.');
    const other = await browserLogin('role=broadcaster&username=streamer');
    await expect(callback(`state=${other}`)).resolves.toMatchObject({ status: 400, html: expect.stringContaining('Twitch did not send a login code.') });
  });

  it('shows an error page for a login that cannot start', async () => {
    await start();
    const response = await fetch(`${url}/auth/twitch/login?role=bot&username=botty`, { redirect: 'manual' });
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('A bot login needs the channel (the broadcaster&#39;s username) it is for.');
  });

  it('lets a script start a login and follow it until it is done', async () => {
    twitch({ code: STREAMER });
    await start();
    const started = await postLogin({ role: 'broadcaster', username: 'streamer' });
    expect(started).toMatchObject({ status: 200, body: { status: 'pending', id: expect.any(String), url: expect.any(String) } });
    const id = started.body.id as string;
    await expect(loginStatus(id)).resolves.toMatchObject({ status: 200, body: { status: 'pending' } });
    await callback(`code=code&state=${id}`);
    await expect(loginStatus(id)).resolves.toMatchObject({
      status: 200, body: { status: 'done', account: { twitchUsername: 'streamer' }, channelReady: false },
    });

    // Its tokens now have every scope: the next login of the account needs no Twitch page.
    await expect(postLogin({ role: 'broadcaster', username: 'streamer' })).resolves.toMatchObject({
      status: 200, body: { status: 'ready', account: { twitchUsername: 'streamer' } },
    });
  });

  it('rejects scripts with an invalid login or an unknown login ID', async () => {
    await start();
    await expect(postLogin({ role: 'broadcaster', username: 'no valid' })).resolves.toMatchObject({
      status: 400, body: { message: '"no valid" is not a valid Twitch username.' },
    });
    await expect(postLogin(undefined)).resolves.toMatchObject({ status: 400 });
    await expect(loginStatus('nope')).resolves.toMatchObject({ status: 404, body: { message: 'This login is unknown or expired' } });
  });

  it('in mode api, stores the login and says the bot has to restart', async () => {
    await getBootedRepos().tokens.saveAccountTokens(STREAMER, { access_token: 'streamer-a', refresh_token: 'r' });
    await getBootedRepos().channels.ensureChannelSettings((await getBootedRepos().users.getUserByTwitchUsername('streamer'))!.id);
    twitch({ streamer: STREAMER, 'bot-code': BOT });
    await start('api');
    const state = await browserLogin('role=bot&username=botty&channel=streamer');
    await expect(callback(`code=bot-code&state=${state}`)).resolves.toMatchObject({ status: 200 });
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledWith('The bot does not run in this process: restart it to start the channel.'));
    expect(supervisor.startChannel).not.toHaveBeenCalled();
  });
});
