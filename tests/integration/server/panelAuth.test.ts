import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunningApplication } from '../../../apps/server/src/index';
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

let application: RunningApplication | undefined;
let url: string;
let otherChannelId: number;

beforeEach(async () => {
  stubServerEnv();
  await bootApp();
  const other = await getBootedRepos().users.ensureUser(OTHER.user_id, OTHER.login);
  await getBootedRepos().channels.ensureChannelSettings(other.id);
  otherChannelId = other.id;
  mockTwitchAccounts(network, { streamer: STREAMER, other: OTHER, mod: MOD, stranger: STRANGER });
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
      body: { user: { id: account!.id, twitchId: STRANGER.user_id, login: 'stranger', username: account!.username, usernameChosen: false } },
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
  it('opens a session for the broadcaster with their channel', async () => {
    const start = await request(url, '/auth/twitch/panel');
    const location = new URL(start.headers.location!);
    expect(location.searchParams.get('scope')).toBe('user:read:moderated_channels');
    expect(location.searchParams.has('force_verify')).toBe(false);

    const done = await request(url, `/auth/twitch/callback?code=streamer&state=${location.searchParams.get('state')}`);
    expect(done.status).toBe(200);
    expect(done.text).toContain('streamer is logged in to the panel.');
    const setCookie = String(done.headers['set-cookie']?.[0]);
    expect(setCookie).toMatch(/; Path=\/; HttpOnly; SameSite=Strict; Max-Age=34560000$/);

    const cookie = setCookie.split(';')[0];
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      status: 200,
      body: { user: { twitchId: '1001', login: 'streamer' }, channels: [{ id: OWNER_USER_ID, name: 'streamer', access: 'broadcaster', bot: 'botty', broadcasterConnected: false, ready: false }] },
    });

    // The bot alone does not make it ready: the broadcaster still has to connect the channel.
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '2002', login: 'botty' }, { access_token: 'b', refresh_token: 'r' });
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      body: { channels: [{ id: OWNER_USER_ID, bot: 'botty', broadcasterConnected: false, ready: false }] },
    });

    // Ready once the broadcaster and the bot have their tokens.
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '1001', login: 'streamer' }, { access_token: 'a', refresh_token: 'r' });
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      body: { channels: [{ id: OWNER_USER_ID, bot: 'botty', broadcasterConnected: true, ready: true }] },
    });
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
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({ status: 200, body: { channels: [] } });

    await getBootedRepos().channelSettings.saveChannelSettings(otherChannelId, { allowModPanel: true });
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      body: { user: { login: 'moddy' }, channels: [{ id: otherChannelId, name: 'other', access: 'moderator', bot: null, broadcasterConnected: false, ready: false }] },
    });
  });

  it('gives other accounts a session without channels', async () => {
    const cookie = await panelLogin(url, 'stranger');
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({ status: 200, body: { channels: [] } });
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
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({ status: 401 });
  });

  it('refuses writes from pages of other sites', async () => {
    const cookie = await panelLogin(url, 'streamer');
    await expect(request(url, '/api/session/logout', { method: 'POST', cookie, headers: { Origin: 'http://evil.test' } }))
      .resolves.toMatchObject({ status: 403, body: { message: 'Requests from other sites are not allowed' } });
    await expect(request(url, '/api/session/logout', { method: 'POST', cookie, headers: { Origin: url } }))
      .resolves.toMatchObject({ status: 204 });
  });

  it('shows an error for a panel login Twitch did not authorize or that lacks the scope', async () => {
    mockTwitchAccounts(network, { noscope: { ...STRANGER, scopes: [] } });
    let start = await request(url, '/auth/twitch/panel');
    let state = new URL(start.headers.location!).searchParams.get('state');
    await expect(request(url, `/auth/twitch/callback?error=access_denied&state=${state}`)).resolves.toMatchObject({
      status: 400, text: expect.stringContaining('Twitch did not authorize the panel login: access_denied.'),
    });
    start = await request(url, '/auth/twitch/panel');
    state = new URL(start.headers.location!).searchParams.get('state');
    const done = await request(url, `/auth/twitch/callback?code=noscope&state=${state}`);
    expect(done).toMatchObject({ status: 400, text: expect.stringContaining('The panel login did not grant: user:read:moderated_channels.') });
    expect(done.headers['set-cookie']).toBeUndefined();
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
