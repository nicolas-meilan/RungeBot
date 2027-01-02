import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@runge-bot/core/utils/logger';
import type { RunningApplication } from '../../../apps/server/src/index';
import { createAccountTokenStore } from '@runge-bot/twitch/auth';
import { LoginFlow } from '@runge-bot/twitch/loginFlow';
import { bootApp, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import {
  createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv,
} from '../../helpers/server';

const network = useMockNetwork();
const supervisor = createSupervisorMock();

const STREAMER = { user_id: '1001', login: 'streamer' };
const OTHER = { user_id: '3003', login: 'other' };
const MOD = { user_id: '4004', login: 'moddy', moderates: ['1001', '3003'] };
const STRANGER = { user_id: '5005', login: 'stranger' };
const BOT = { user_id: '2002', login: 'botty' };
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
/** What every panel login asks for: the broadcaster's scopes and the bot's. */
const PANEL_SCOPES = [...new Set([...BROADCASTER_SCOPES, ...BOT_SCOPES])].sort();

let application: RunningApplication | undefined;
let url: string;
let otherChannelId: number;
let ownerPublicId: string;
let otherPublicId: string;

beforeEach(async () => {
  stubServerEnv();
  await bootApp();
  const other = await getBootedRepos().users.ensureUser(OTHER.user_id, OTHER.login);
  ownerPublicId = (await getBootedRepos().users.getUserByTwitchId(STREAMER.user_id))!.publicId;
  await getBootedRepos().channels.ensureChannelSettings(other.id);
  otherChannelId = other.id;
  otherPublicId = other.publicId;
  mockTwitchAccounts(network, { streamer: STREAMER, other: OTHER, mod: MOD, stranger: STRANGER, botty: BOT });
  ({ application, url } = await startTestServer(supervisor));
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

describe('panel accounts', () => {
  const GENERIC_USERNAME = expect.stringMatching(/^user_[0-9a-f]{8}$/);

  it('gives anyone who logs in an account with a generic username to change', async () => {
    const cookie = await panelLogin(url, 'stranger');
    const account = await getBootedRepos().users.getUserByTwitchUsername('stranger');
    expect(account).toMatchObject({ twitchId: STRANGER.user_id, username: GENERIC_USERNAME });
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      status: 200,
      body: { user: { id: account!.publicId, twitchId: STRANGER.user_id, login: 'stranger', username: account!.username, usernameChosen: false } },
    });
  });

  it('changes the username, and a new login keeps it', async () => {
    const cookie = await panelLogin(url, 'stranger');
    await expect(request(url, '/api/session/username', { method: 'PUT', cookie, body: { username: ' Nuevo_Nombre ' } }))
      .resolves.toMatchObject({ status: 200, body: { username: 'nuevo_nombre', usernameChosen: true } });

    const again = await panelLogin(url, 'stranger');
    await expect(request(url, '/api/session', { cookie: again })).resolves.toMatchObject({
      body: { user: { login: 'stranger', username: 'nuevo_nombre', usernameChosen: true } },
    });
  });

  it('rejects invalid and taken usernames with the reason', async () => {
    const cookie = await panelLogin(url, 'stranger');
    const taken = (await getBootedRepos().users.getUserByTwitchUsername('other'))!.username;
    for (const [username, message] of [
      ['no', 'The username must have 3 to 25 letters, numbers, or underscores.'],
      ['con espacio', 'The username must have 3 to 25 letters, numbers, or underscores.'],
      [taken, `The username ${taken} is taken.`],
    ]) {
      await expect(request(url, '/api/session/username', { method: 'PUT', cookie, body: { username } }))
        .resolves.toMatchObject({ status: 400, body: { message } });
    }
    await expect(request(url, '/api/session/username', { method: 'PUT', cookie, body: {} })).resolves.toMatchObject({ status: 400 });
  });

  it('needs a session and the same origin to change the username', async () => {
    await expect(request(url, '/api/session/username', { method: 'PUT', body: { username: 'nadie' } }))
      .resolves.toMatchObject({ status: 401 });
    const cookie = await panelLogin(url, 'stranger');
    await expect(request(url, '/api/session/username', {
      method: 'PUT', cookie, body: { username: 'nadie' }, headers: { Origin: 'https://evil.test' },
    })).resolves.toMatchObject({ status: 403 });
  });
});

describe('panel login', () => {
  it('is the broadcaster login: it stores the tokens and opens a session with the connected channel', async () => {
    const start = await request(url, '/auth/twitch/panel');
    const location = new URL(start.headers.location!);
    expect(location.searchParams.get('scope')).toBe(PANEL_SCOPES.join(' '));
    // Twitch shows the account, so another one can be chosen.
    expect(location.searchParams.get('force_verify')).toBe('true');

    const done = await request(url, `/auth/twitch/callback?code=streamer&state=${location.searchParams.get('state')}`);
    expect(done.status).toBe(200);
    expect(done.text).toContain('streamer is logged in to the panel.');
    const setCookie = String(done.headers['set-cookie']?.[0]);
    expect(setCookie).toMatch(/; Path=\/; HttpOnly; SameSite=Strict; Max-Age=34560000$/);

    await expect(getBootedRepos().tokens.loadAccountTokens('1001')).resolves.toEqual({ access_token: 'streamer-a', refresh_token: 'streamer-r' });
    const cookie = setCookie.split(';')[0];
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      status: 200,
      body: { user: { id: ownerPublicId, twitchId: '1001', login: 'streamer' }, channels: [{ id: ownerPublicId, name: 'streamer', access: 'broadcaster', bot: 'botty', broadcasterConnected: true, ready: false }] },
    });

    // Ready once the bot has its tokens too.
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'b', refresh_token: 'r' });
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      body: { channels: [{ id: ownerPublicId, bot: 'botty', broadcasterConnected: true, ready: true }] },
    });
  });

  it('starts a channel that the login left ready', async () => {
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'b', refresh_token: 'r' });
    supervisor.startChannel.mockClear();
    await panelLogin(url, 'streamer');
    await vi.waitFor(() => expect(supervisor.startChannel).toHaveBeenCalledWith(OWNER_USER_ID));
  });

  it('logs in an account that is also a bot at once: the first login already asks for its bot\'s scopes', async () => {
    const start = await request(url, '/auth/twitch/panel?returnTo=/setup');
    const done = await request(url, `/auth/twitch/callback?code=botty&state=${new URL(start.headers.location!).searchParams.get('state')}`);
    expect(done).toMatchObject({ status: 302, headers: { location: '/setup' } });
    expect(String(done.headers['set-cookie']?.[0])).toMatch(/^runge_bot_session=/);
    await expect(getBootedRepos().tokens.loadAccountTokens('2002')).resolves.toEqual({ access_token: 'botty-a', refresh_token: 'botty-r' });
  });

  it('refuses a panel login that lacks the bot\'s scopes, and stores nothing', async () => {
    mockTwitchAccounts(network, { partial: { ...BOT, scopes: BROADCASTER_SCOPES } });
    const start = await request(url, '/auth/twitch/panel');
    const first = await request(url, `/auth/twitch/callback?code=partial&state=${new URL(start.headers.location!).searchParams.get('state')}`);
    // The panel login checks the scopes it asked for: without the bot's, nothing is stored.
    expect(first.status).toBe(302);
    expect(new URL(first.headers.location!, 'http://x').searchParams.get('loginError')).toBe(`The panel login did not grant: ${BOT_SCOPES.filter((scope) => !BROADCASTER_SCOPES.includes(scope)).join(', ')}.`);
    await expect(getBootedRepos().tokens.loadAccountTokens('2002')).resolves.toBeUndefined();
  });

  it('sends a browser that already has a session straight back, without Twitch', async () => {
    const cookie = await panelLogin(url, 'streamer');
    await expect(request(url, '/auth/twitch/panel?returnTo=/channels/1', { cookie })).resolves.toMatchObject({ status: 302, headers: { location: '/channels/1' } });
    await expect(request(url, '/auth/twitch/panel?returnTo=//evil.test', { cookie })).resolves.toMatchObject({ status: 302, headers: { location: '/' } });
  });

  it('goes back to a path of the server, never to another site', async () => {
    for (const [returnTo, expected] of [['/panel/x?y=1', '/panel/x?y=1'], ['//evil.test', undefined], ['https://evil.test', undefined]]) {
      const start = await request(url, `/auth/twitch/panel?returnTo=${encodeURIComponent(returnTo!)}`);
      const state = new URL(start.headers.location!).searchParams.get('state');
      const done = await request(url, `/auth/twitch/callback?code=streamer&state=${state}`);
      expect(done.status).toBe(expected ? 302 : 200);
      expect(done.headers.location).toBe(expected);
    }
  });

  it('lets moderators in only to the channels that allow it', async () => {
    const cookie = await panelLogin(url, 'mod');
    const moderated = async () => (await request(url, '/api/session', { cookie })).body.channels
      .filter((channel: { access: string }) => channel.access === 'moderator');
    await expect(moderated()).resolves.toEqual([]);

    await getBootedRepos().channelSettings.saveChannelSettings(otherChannelId, { allowModPanel: true });
    await expect(moderated()).resolves.toEqual([
      { id: otherPublicId, name: 'other', access: 'moderator', bot: null, broadcasterConnected: false, ready: false },
    ]);
  });

  it('gives every other account its own channel, with its own account as the bot, and starts it', async () => {
    supervisor.startChannel.mockClear();
    const cookie = await panelLogin(url, 'stranger');
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      status: 200, body: { channels: [{ name: 'stranger', access: 'broadcaster', bot: 'stranger', broadcasterConnected: true, ready: true }] },
    });
    const stranger = (await getBootedRepos().users.getUserByTwitchUsername('stranger'))!;
    await vi.waitFor(() => expect(supervisor.startChannel).toHaveBeenCalledWith(stranger.id));
  });

  it('keeps the bot a channel already has', async () => {
    await panelLogin(url, 'streamer');
    await expect(getBootedRepos().channels.getChannelBot('streamer')).resolves.toMatchObject({ twitchUsername: 'botty' });
  });

  it('gives no bot to the channel of someone who moderates another channel here', async () => {
    const cookie = await panelLogin(url, 'mod');
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      body: { channels: [{ name: 'moddy', access: 'broadcaster', bot: null, broadcasterConnected: true, ready: false }] },
    });
  });

  it('leaves a channel without a bot when the account\'s login lacks the bot\'s scopes', async () => {
    // An older login: the account and its tokens, from before the panel asked for the bot's scopes.
    await getBootedRepos().users.ensureUser(STRANGER.user_id, STRANGER.login);
    const logins = new LoginFlow(getBootedRepos(), createAccountTokenStore(getBootedRepos()));
    await logins.completeBroadcaster({ ...STRANGER, scopes: BROADCASTER_SCOPES }, { access_token: 'a', refresh_token: 'r' });
    await expect(getBootedRepos().channels.getChannelBot('stranger')).resolves.toBeUndefined();
    // Its next login with every scope makes it its own bot.
    await logins.completeBroadcaster({ ...STRANGER, scopes: PANEL_SCOPES }, { access_token: 'b', refresh_token: 'r' });
    await expect(getBootedRepos().channels.getChannelBot('stranger')).resolves.toMatchObject({ twitchUsername: 'stranger' });
  });

  it('refuses requests without a valid session', async () => {
    await expect(request(url, '/api/session')).resolves.toMatchObject({ status: 401, body: { message: 'Log in to the panel first' } });
    await expect(request(url, '/api/session', { cookie: `runge_bot_session=${'x'.repeat(43)}` })).resolves.toMatchObject({ status: 401 });
  });

  it('ends the session on logout', async () => {
    const cookie = await panelLogin(url, 'streamer');
    const logout = await request(url, '/api/session/logout', { method: 'POST', cookie });
    expect(logout.status).toBe(204);
    expect(String(logout.headers['set-cookie']?.[0])).toMatch(/^runge_bot_session=; .*Max-Age=0/);
    expect(logger.info).toHaveBeenCalledWith('streamer logged out of the panel.');
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({ status: 401 });
  });

  it('disconnects the account: revokes its token, deletes its tokens and sessions, and stops its channels', async () => {
    const revoked: string[] = [];
    network.use(http.post('https://id.twitch.tv/oauth2/revoke', async ({ request: revoke }) => {
      revoked.push(await revoke.text());
      return new HttpResponse(null, { status: 200 });
    }));
    const cookie = await panelLogin(url, 'streamer');
    const otherBrowser = await panelLogin(url, 'streamer');
    const { access_token: accessToken } = (await getBootedRepos().tokens.loadAccountTokens(STREAMER.user_id))!;

    const disconnect = await request(url, '/api/session/disconnect', { method: 'POST', cookie });
    expect(disconnect.status).toBe(204);
    expect(String(disconnect.headers['set-cookie']?.[0])).toMatch(/^runge_bot_session=; .*Max-Age=0/);
    expect(revoked).toEqual([`client_id=test-client-id&token=${accessToken}`]);
    await expect(getBootedRepos().tokens.loadAccountTokens(STREAMER.user_id)).resolves.toBeUndefined();
    expect(supervisor.stopAccountChannels).toHaveBeenCalledWith(STREAMER.user_id);
    await expect(request(url, '/api/session', { cookie: otherBrowser })).resolves.toMatchObject({ status: 401 });
    expect(logger.info).toHaveBeenCalledWith('streamer disconnected their account from the bot.');
  });

  it('refuses writes from pages of other sites', async () => {
    const cookie = await panelLogin(url, 'streamer');
    await expect(request(url, '/api/session/logout', { method: 'POST', cookie, headers: { Origin: 'http://evil.test' } }))
      .resolves.toMatchObject({ status: 403, body: { message: 'Requests from other sites are not allowed' } });
    await expect(request(url, '/api/session/logout', { method: 'POST', cookie, headers: { Origin: url } }))
      .resolves.toMatchObject({ status: 204 });
  });

  it('goes back to the panel with the reason when Twitch did not authorize the login or it lacks the scope', async () => {
    const failure = (location: string | undefined) => {
      const target = new URL(location!, 'http://x');
      return [target.pathname, target.searchParams.get('loginError')];
    };
    mockTwitchAccounts(network, { noscope: { ...STRANGER, scopes: [] } });
    let start = await request(url, '/auth/twitch/panel?returnTo=/setup');
    let state = new URL(start.headers.location!).searchParams.get('state');
    const denied = await request(url, `/auth/twitch/callback?error=access_denied&state=${state}`);
    expect(denied.status).toBe(302);
    expect(failure(denied.headers.location)).toEqual(['/setup', 'Twitch did not authorize the panel login: access_denied.']);
    start = await request(url, '/auth/twitch/panel');
    state = new URL(start.headers.location!).searchParams.get('state');
    const done = await request(url, `/auth/twitch/callback?code=noscope&state=${state}`);
    expect(done.status).toBe(302);
    expect(failure(done.headers.location)).toEqual(['/', `The panel login did not grant: ${PANEL_SCOPES.join(', ')}.`]);
    expect(done.headers['set-cookie']).toBeUndefined();
  });

  it('forgets the reason of an old failure once the login works', async () => {
    const start = await request(url, `/auth/twitch/panel?returnTo=${encodeURIComponent('/channels/1?tab=x&loginError=old')}`);
    const state = new URL(start.headers.location!).searchParams.get('state');
    const done = await request(url, `/auth/twitch/callback?code=streamer&state=${state}`);
    expect(done).toMatchObject({ status: 302, headers: { location: '/channels/1?tab=x' } });
    const cookie = String(done.headers['set-cookie']?.[0]).split(';')[0];
    await expect(request(url, `/auth/twitch/panel?returnTo=${encodeURIComponent('/?loginError=old')}`, { cookie }))
      .resolves.toMatchObject({ status: 302, headers: { location: '/' } });
  });

  it('goes to the panel when a login expired or was already used', async () => {
    const start = await request(url, '/auth/twitch/panel?returnTo=/setup');
    const state = new URL(start.headers.location!).searchParams.get('state');
    await request(url, `/auth/twitch/callback?code=streamer&state=${state}`);
    const again = await request(url, `/auth/twitch/callback?code=streamer&state=${state}`);
    expect(again).toMatchObject({ status: 302, headers: { location: '/?loginError=This+login+is+unknown+or+expired.+Start+it+again.' } });
    expect(again.headers['set-cookie']).toBeUndefined();
  });
});

describe('account logins from outside this machine', () => {
  const remote = { Host: 'bot.example.com' };

  it('need a panel session of that broadcaster', async () => {
    await expect(request(url, '/auth/twitch/login?role=broadcaster&username=streamer', { headers: remote }))
      .resolves.toMatchObject({ status: 403 });
    const cookie = await panelLogin(url, 'streamer');
    const own = await request(url, '/auth/twitch/login?role=broadcaster&username=Streamer', { headers: remote, cookie });
    expect(own.status).toBe(302);
    await expect(request(url, '/auth/twitch/login?role=broadcaster&username=other', { headers: remote, cookie }))
      .resolves.toMatchObject({ status: 403 });
  });

  it('let a broadcaster log in the bot of their own channel only', async () => {
    const cookie = await panelLogin(url, 'streamer');
    const own = await request(url, '/auth/twitch/logins', {
      method: 'POST', headers: remote, cookie, body: { role: 'bot', username: 'botty', channel: 'streamer' },
    });
    expect(own).toMatchObject({ status: 200, body: { status: 'pending' } });
    await expect(request(url, `/auth/twitch/logins/${own.body.id}`, { headers: remote, cookie })).resolves.toMatchObject({ status: 200 });
    await expect(request(url, '/auth/twitch/logins', {
      method: 'POST', headers: remote, cookie, body: { role: 'bot', username: 'botty', channel: 'other' },
    })).resolves.toMatchObject({ status: 403 });
  });

  it('are refused for a local address with a foreign Host (DNS rebinding)', async () => {
    await expect(request(url, '/auth/twitch/logins', {
      method: 'POST', headers: { Host: 'rebound.evil.test' }, body: { role: 'broadcaster', username: 'streamer' },
    })).resolves.toMatchObject({ status: 403 });
  });
});

describe('account logins on a published server', () => {
  const login = (headers: Record<string, string> = {}) => request(url, '/auth/twitch/logins', {
    method: 'POST', headers, body: { role: 'broadcaster', username: 'streamer' },
  });

  it('do not trust a request for looking local, only a script of the installation', async () => {
    await application!.stop();
    stubServerEnv();
    vi.stubEnv('LOGIN_REDIRECT_URI', 'https://bot.example.com/auth/twitch/callback');
    vi.resetModules();
    await bootApp();
    ({ application, url } = await startTestServer(supervisor));
    const { getLocalScriptProof, LOCAL_SCRIPT_HEADER } = await import('@runge-bot/config/publicServer');

    await expect(login()).resolves.toMatchObject({ status: 403 });
    await expect(login({ [LOCAL_SCRIPT_HEADER]: 'guess' })).resolves.toMatchObject({ status: 403 });
    await expect(login({ [LOCAL_SCRIPT_HEADER]: getLocalScriptProof() })).resolves.toMatchObject({ status: 200 });
  });
});
