import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunningApplication } from '../../../apps/server/src/index';
import { bootApp, getBootedRepos } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import {
  createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv,
} from '../../helpers/server';
import { mockTwitchDevice } from '../../helpers/twitchDevice';

const network = useMockNetwork();
const supervisor = createSupervisorMock();

const BOT_SCOPES = ['chat:edit', 'chat:read', 'clips:edit', 'moderator:manage:banned_users', 'moderator:read:followers'];
const BROADCASTER_SCOPES = [
  'bits:read', 'channel:edit:commercial', 'channel:manage:ads', 'channel:manage:broadcast', 'channel:manage:moderators',
  'channel:manage:polls', 'channel:manage:predictions', 'channel:manage:raids', 'channel:manage:vips', 'channel:read:ads',
  'channel:read:redemptions', 'channel:read:subscriptions', 'moderator:manage:announcements', 'moderator:manage:blocked_terms',
  'moderator:manage:chat_messages', 'moderator:manage:chat_settings', 'moderator:manage:shield_mode', 'moderator:manage:shoutouts',
  'moderator:manage:warnings', 'moderator:read:chatters', 'moderator:read:followers', 'user:read:moderated_channels',
];
const ACCOUNTS = {
  newcomer: { user_id: '3003', login: 'newcomer', scopes: [...new Set([...BROADCASTER_SCOPES, ...BOT_SCOPES])].sort() },
  stranger: { user_id: '5005', login: 'stranger' },
  botty: { user_id: '2002', login: 'botty', scopes: BOT_SCOPES },
  streamer: { user_id: '1001', login: 'streamer', scopes: BOT_SCOPES },
};

let application: RunningApplication | undefined;
let url: string;
let twitch: ReturnType<typeof mockTwitchDevice>;

/** Moves the clock past Twitch's interval, so the next question reaches Twitch. */
const later = () => { vi.setSystemTime(Date.now() + 6_000); };

const start = async (body: unknown, headers: Record<string, string> = {}) => request(url, '/auth/twitch/device', { method: 'POST', body, headers });

const boot = async (distribution: 'desktop' | 'server') => {
  vi.stubEnv('DISTRIBUTION', distribution);
  stubServerEnv();
  await bootApp();
  mockTwitchAccounts(network, ACCOUNTS);
  twitch = mockTwitchDevice(network);
  ({ application, url } = await startTestServer(supervisor));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

describe('logins with a code on a server', () => {
  it('do not exist: only the desktop app\'s public Twitch app may use them', async () => {
    await boot('server');
    await expect(start({ kind: 'panel' })).resolves.toMatchObject({ status: 404 });
    await expect(request(url, '/auth/twitch/device/whatever')).resolves.toMatchObject({ status: 404 });
    expect(twitch.issued).toHaveLength(0);
  });
});

describe('logins with a code in the desktop app', () => {
  beforeEach(async () => { await boot('desktop'); });

  it('logs in to the panel: the answer that says it ended opens the session', async () => {
    const started = await start({ kind: 'panel' });
    expect(started).toMatchObject({
      status: 200,
      body: { id: expect.stringMatching(/^[\w-]{43}$/), state: { status: 'pending', userCode: 'CODE1', again: false } },
    });
    expect(twitch.issued[0]!.clientId).toBe('test-public-client-id');
    const { id } = started.body as { id: string };

    const waiting = await request(url, `/auth/twitch/device/${id}`);
    expect(waiting).toMatchObject({ status: 200, body: { status: 'pending', userCode: 'CODE1' } });
    expect(waiting.headers['cache-control']).toBe('no-store');
    expect(waiting.headers['set-cookie']).toBeUndefined();

    twitch.answer('device-1', { code: 'newcomer' });
    later();
    const done = await request(url, `/auth/twitch/device/${id}`);
    expect(done).toMatchObject({ status: 200, body: { status: 'done', account: 'newcomer' } });
    const cookie = String(done.headers['set-cookie']?.[0] ?? '').split(';')[0];
    expect(cookie).toMatch(/^runge_bot_session=[\w-]{43}$/);
    expect(String(done.headers['set-cookie']?.[0])).toContain('HttpOnly; SameSite=Strict');
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({
      status: 200,
      body: { user: { login: 'newcomer' }, channels: [{ name: 'newcomer', access: 'broadcaster', bot: 'newcomer', ready: true }] },
    });

    // Told once: the same ID opens nothing else.
    await expect(request(url, `/auth/twitch/device/${id}`)).resolves.toMatchObject({
      status: 404, body: { message: 'This login is unknown or expired. Start it again.' },
    });
  });

  it('replaces the window\'s session when it logs in again', async () => {
    const old = await panelLogin(url, 'stranger');
    const { id } = (await start({ kind: 'panel' })).body as { id: string };
    twitch.answer('device-1', { code: 'stranger' });
    later();
    const done = await request(url, `/auth/twitch/device/${id}`, { cookie: old });
    const cookie = String(done.headers['set-cookie']?.[0] ?? '').split(';')[0];
    expect(cookie).not.toBe(old);
    await expect(request(url, '/api/session', { cookie: old })).resolves.toMatchObject({ status: 401 });
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({ status: 200 });
  });

  it('logs in the bot of a channel: its tokens, and no session', async () => {
    const started = await start({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    expect(started).toMatchObject({ status: 200, body: { state: { account: 'botty' } } });
    twitch.answer('device-1', { code: 'botty' });
    later();
    const done = await request(url, `/auth/twitch/device/${(started.body as { id: string }).id}`);
    expect(done).toMatchObject({ status: 200, body: { status: 'done', account: 'botty' } });
    expect(done.headers['set-cookie']).toBeUndefined();
    expect(await getBootedRepos().tokens.loadAccountTokens('2002')).toEqual({ access_token: 'botty-a', refresh_token: 'botty-r' });
  });

  it('says why it failed, and stores nothing', async () => {
    const started = await start({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    twitch.answer('device-1', { code: 'streamer' });
    later();
    await expect(request(url, `/auth/twitch/device/${(started.body as { id: string }).id}`)).resolves.toMatchObject({
      status: 200,
      body: { status: 'failed', error: 'Twitch authorized "streamer", not "botty". Log in to Twitch as botty and try again.' },
    });
    expect(await getBootedRepos().tokens.loadAccountTokens('2002')).toBeUndefined();
  });

  it('gives a login up', async () => {
    const { id } = (await start({ kind: 'panel' })).body as { id: string };
    twitch.answer('device-1', { code: 'newcomer' });
    await expect(request(url, `/auth/twitch/device/${id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 204 });
    later();
    await expect(request(url, `/auth/twitch/device/${id}`)).resolves.toMatchObject({ status: 404 });
    expect(await getBootedRepos().users.getUserByTwitchId('3003')).toBeUndefined();
  });

  it('rejects a login it cannot start, with the reason', async () => {
    await expect(start({ kind: 'account', role: 'bot', username: 'botty', channel: 'nobody' })).resolves.toMatchObject({
      status: 400, body: { message: 'nobody has no channel yet: log in the broadcaster first.' },
    });
    await expect(start({ kind: 'nothing' })).resolves.toMatchObject({ status: 400 });
    twitch.failStart();
    await expect(start({ kind: 'panel' })).resolves.toMatchObject({
      status: 400, body: { message: 'Twitch did not give a login code. Try again.' },
    });
  });

  it('answers only this computer, never a page of another site', async () => {
    await expect(start({ kind: 'panel' }, { Host: 'evil.test' })).resolves.toMatchObject({ status: 403 });
    await expect(start({ kind: 'panel' }, { Origin: 'https://evil.test' })).resolves.toMatchObject({ status: 403 });
    const { id } = (await start({ kind: 'panel' })).body as { id: string };
    await expect(request(url, `/auth/twitch/device/${id}`, { headers: { Host: 'evil.test' } })).resolves.toMatchObject({ status: 403 });
    await expect(request(url, `/auth/twitch/device/${id}`, { method: 'DELETE', headers: { Origin: 'https://evil.test' } }))
      .resolves.toMatchObject({ status: 403 });
    expect(twitch.issued).toHaveLength(1);
  });
});
