import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceLoginFlow, DeviceLoginState } from '@runge-bot/twitch/deviceLogin';
import { bootApp, getBootedRepos } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import { mockTwitchAccounts } from '../../helpers/server';
import { mockTwitchDevice } from '../../helpers/twitchDevice';

const network = useMockNetwork();

const BROADCASTER_SCOPES = [
  'bits:read', 'channel:edit:commercial', 'channel:manage:ads', 'channel:manage:broadcast', 'channel:manage:moderators',
  'channel:manage:polls', 'channel:manage:predictions', 'channel:manage:raids', 'channel:manage:vips', 'channel:read:ads',
  'channel:read:redemptions', 'channel:read:subscriptions', 'moderator:manage:announcements', 'moderator:manage:blocked_terms',
  'moderator:manage:chat_messages', 'moderator:manage:chat_settings', 'moderator:manage:shield_mode', 'moderator:manage:shoutouts',
  'moderator:manage:warnings', 'moderator:read:chatters', 'moderator:read:followers', 'user:read:moderated_channels',
];
const BOT_SCOPES = ['chat:edit', 'chat:read', 'clips:edit', 'moderator:manage:banned_users', 'moderator:read:followers'];
const ALL_SCOPES = [...new Set([...BROADCASTER_SCOPES, ...BOT_SCOPES])].sort();

/** Login codes of the mocked Twitch: each one is an account that authorized a code, with the scopes it granted. */
const ACCOUNTS = {
  streamer: { user_id: '1001', login: 'streamer', scopes: ALL_SCOPES },
  botty: { user_id: '2002', login: 'botty', scopes: BOT_SCOPES },
  bottyPartial: { user_id: '2002', login: 'botty', scopes: ['chat:read'] },
  newcomer: { user_id: '3003', login: 'newcomer', scopes: BROADCASTER_SCOPES, moderates: ['1001'] },
  ownBotFirst: { user_id: '4004', login: 'ownbot', scopes: BROADCASTER_SCOPES },
  ownBotAll: { user_id: '4004', login: 'ownbot', scopes: ALL_SCOPES },
};

let now: number;
let flow: DeviceLoginFlow;
let twitch: ReturnType<typeof mockTwitchDevice>;
const onChannelReady = vi.fn();

const createFlow = async (): Promise<DeviceLoginFlow> => {
  const { createAccountTokenStore } = await import('@runge-bot/twitch/auth');
  const { LoginFlow } = await import('@runge-bot/twitch/loginFlow');
  const { DeviceLoginFlow: Flow } = await import('@runge-bot/twitch/deviceLogin');
  const logins = new LoginFlow(getBootedRepos(), createAccountTokenStore(getBootedRepos()), { onChannelReady, now: () => now });
  return new Flow(logins, () => now);
};

/** Moves the clock past the interval and asks once. */
const pollLater = async (id: string, ms = 5_000): Promise<DeviceLoginState | undefined> => {
  now += ms;
  return flow.poll(id);
};

beforeEach(async () => {
  now = 1_000_000;
  onChannelReady.mockReset();
  await bootApp();
  mockTwitchAccounts(network, ACCOUNTS);
  twitch = mockTwitchDevice(network);
  flow = await createFlow();
});

describe('an account login with a code', () => {
  it('asks Twitch for a code with the scopes of every role the account has, and says which account authorizes it', async () => {
    const { id, state } = await flow.begin({ kind: 'account', role: 'bot', username: '@Botty', channel: 'streamer' });

    expect(id).toMatch(/^[\w-]{43}$/);
    expect(twitch.issued).toEqual([{ deviceCode: 'device-1', userCode: 'CODE1', clientId: 'test-client-id', scopes: BOT_SCOPES }]);
    expect(state).toEqual({
      status: 'pending',
      userCode: 'CODE1',
      verificationUri: 'https://www.twitch.tv/activate?public=true&device-code=CODE1',
      expiresAt: 1_000_000 + 1_800_000,
      account: 'botty',
      again: false,
    });
  });

  it('asks Twitch at most once per interval, and stores the tokens of the account once it authorized', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });

    expect(await flow.poll(id)).toMatchObject({ status: 'pending' });
    expect(twitch.polls).toHaveLength(0);
    expect(await pollLater(id)).toMatchObject({ status: 'pending', userCode: 'CODE1' });
    expect(twitch.polls).toEqual([{
      client_id: 'test-client-id',
      client_secret: 'test-client-secret',
      scopes: BOT_SCOPES.join(' '),
      device_code: 'device-1',
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }]);
    expect(await pollLater(id, 1_000)).toMatchObject({ status: 'pending' });
    expect(twitch.polls).toHaveLength(1);

    twitch.answer('device-1', { code: 'botty' });
    const done = await pollLater(id);
    expect(done).toMatchObject({
      status: 'done',
      outcome: { kind: 'account', result: { account: { twitchUsername: 'botty' }, channel: { twitchUsername: 'streamer' } } },
    });
    expect(await getBootedRepos().tokens.loadAccountTokens('2002')).toEqual({ access_token: 'botty-a', refresh_token: 'botty-r' });
    // Told once: afterwards it is unknown.
    expect(await pollLater(id)).toBeUndefined();
  });

  it('asks less often when Twitch says slow_down, and keeps waiting when Twitch does not answer', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    twitch.answer('device-1', 'slow_down');
    expect(await pollLater(id)).toMatchObject({ status: 'pending' });
    twitch.answer('device-1', 'unavailable');
    expect(await pollLater(id)).toMatchObject({ status: 'pending' });
    expect(twitch.polls).toHaveLength(1);
    expect(await pollLater(id, 5_000)).toMatchObject({ status: 'pending' });
    expect(twitch.polls).toHaveLength(2);
  });

  it('stores nothing when another account authorized it', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    twitch.answer('device-1', { code: 'streamer' });

    expect(await pollLater(id)).toEqual({
      status: 'failed',
      error: 'Twitch authorized "streamer", not "botty". Log in to Twitch as botty and try again.',
    });
    expect(await getBootedRepos().tokens.loadAccountTokens('2002')).toBeUndefined();
    expect(await getBootedRepos().tokens.loadAccountTokens('1001')).toBeUndefined();
  });

  it('stores nothing when the account did not grant every scope', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    twitch.answer('device-1', { code: 'bottyPartial' });
    expect(await pollLater(id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/^The login of botty did not grant: /) });
    expect(await getBootedRepos().tokens.loadAccountTokens('2002')).toBeUndefined();
  });

  it('says that Twitch refused it, with the words the panel translates', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    twitch.answer('device-1', { refused: 'access_denied' });
    expect(await pollLater(id)).toEqual({ status: 'failed', error: 'Twitch did not authorize the login of botty: access_denied.' });
  });

  it('stores nothing once it was given up, even if Twitch authorized it', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    twitch.answer('device-1', { code: 'botty' });
    expect(flow.cancel(id)).toBe(true);
    expect(await pollLater(id)).toBeUndefined();
    expect(twitch.polls).toHaveLength(0);
    expect(await getBootedRepos().tokens.loadAccountTokens('2002')).toBeUndefined();
  });

  it('fails when the code expired, without asking Twitch', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    expect(await pollLater(id, 1_800_000)).toEqual({ status: 'failed', error: 'This login is unknown or expired. Start it again.' });
    expect(twitch.polls).toHaveLength(0);
  });

  it('checks the login before asking Twitch: a bot needs a channel that exists', async () => {
    await expect(flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'nobody' }))
      .rejects.toThrow('nobody has no channel yet: log in the broadcaster first.');
    await expect(flow.begin({ kind: 'account', role: 'bot', username: 'not a login!', channel: 'streamer' }))
      .rejects.toThrow('"not a login!" is not a valid Twitch username.');
    expect(twitch.issued).toHaveLength(0);
  });

  it('fails with a message when Twitch gives no code', async () => {
    twitch.failStart();
    await expect(flow.begin({ kind: 'panel' })).rejects.toThrow('Twitch did not give a login code. Try again.');
  });

  it('two questions at once: only one hears how it ended', async () => {
    const { id } = await flow.begin({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
    twitch.answer('device-1', { code: 'botty' });
    now += 5_000;
    const answers = await Promise.all([flow.poll(id), flow.poll(id)]);
    expect(answers.filter((answer) => answer?.status === 'done')).toHaveLength(1);
    expect(answers.filter((answer) => answer === undefined)).toHaveLength(1);
    expect(twitch.polls).toHaveLength(1);
  });

  it('keeps only the newest logins when too many wait', async () => {
    const first = await flow.begin({ kind: 'panel' });
    for (let i = 0; i < 10; i++) await flow.begin({ kind: 'panel' });
    expect(await flow.poll(first.id)).toBeUndefined();
  });
});

describe('the panel login with a code', () => {
  it('asks for the broadcaster scopes and, once authorized, stores the account and gives who logged in', async () => {
    const { id, state } = await flow.begin({ kind: 'panel' });
    expect(state).toMatchObject({ status: 'pending', again: false });
    expect(state).not.toHaveProperty('account');
    expect(twitch.issued[0]!.scopes).toEqual(BROADCASTER_SCOPES);

    twitch.answer('device-1', { code: 'newcomer' });
    const done = await pollLater(id);
    expect(done).toMatchObject({
      status: 'done',
      outcome: { kind: 'panel', identity: { twitchId: '3003', login: 'newcomer', moderatedTwitchIds: ['1001'] }, accountId: expect.any(Number) },
    });
    const account = await getBootedRepos().users.getUserByTwitchId('3003');
    expect(account).toBeDefined();
    expect((await getBootedRepos().channels.getAccountRoles(account!.id)).broadcaster).toBe(true);
    expect(await getBootedRepos().tokens.loadAccountTokens('3003')).toEqual({ access_token: 'newcomer-a', refresh_token: 'newcomer-r' });
  });

  it('asks for a second code with every role\'s scopes when the account is also a bot, so its bot keeps them', async () => {
    const own = await getBootedRepos().users.ensureUser('4004', 'ownbot');
    await getBootedRepos().channels.assignBotToChannel(own.id, await getBootedRepos().channels.ensureBot(own.id));
    await getBootedRepos().tokens.saveAccountTokens({ user_id: '4004', login: 'ownbot' }, { access_token: 'old-a', refresh_token: 'old-r' });

    const { id } = await flow.begin({ kind: 'panel' });
    twitch.answer('device-1', { code: 'ownBotFirst' });
    const again = await pollLater(id);
    expect(again).toMatchObject({ status: 'pending', userCode: 'CODE2', again: true });
    expect(twitch.issued[1]!.scopes).toEqual(ALL_SCOPES);
    // The first tokens would take its bot's scopes away: they are not stored.
    expect(await getBootedRepos().tokens.loadAccountTokens('4004')).toEqual({ access_token: 'old-a', refresh_token: 'old-r' });

    twitch.answer('device-2', { code: 'ownBotAll' });
    expect(await pollLater(id)).toMatchObject({ status: 'done', outcome: { kind: 'panel', identity: { login: 'ownbot' } } });
    expect(await getBootedRepos().tokens.loadAccountTokens('4004')).toEqual({ access_token: 'ownBotAll-a', refresh_token: 'ownBotAll-r' });
  });

  it('fails when the second code still lacks a scope', async () => {
    const own = await getBootedRepos().users.ensureUser('4004', 'ownbot');
    await getBootedRepos().channels.assignBotToChannel(own.id, await getBootedRepos().channels.ensureBot(own.id));

    const { id } = await flow.begin({ kind: 'panel' });
    twitch.answer('device-1', { code: 'ownBotFirst' });
    await pollLater(id);
    twitch.answer('device-2', { code: 'ownBotFirst' });
    expect(await pollLater(id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/^The panel login did not grant: chat:edit/) });
  });

  it('says that Twitch refused it as the panel login', async () => {
    const { id } = await flow.begin({ kind: 'panel' });
    twitch.answer('device-1', { refused: 'access_denied' });
    expect(await pollLater(id)).toEqual({ status: 'failed', error: 'Twitch did not authorize the panel login: access_denied.' });
  });
});

describe('Twitch\'s Device Code Flow', () => {
  type Auth = typeof import('@runge-bot/twitch/auth');
  let auth: Auth;
  const answerDevice = (body: Record<string, unknown>) => network.use(
    http.post('https://id.twitch.tv/oauth2/device', () => HttpResponse.json(body)),
  );
  beforeEach(async () => { auth = await import('@runge-bot/twitch/auth'); });

  it('uses Twitch\'s example timing when the answer leaves it out', async () => {
    answerDevice({ device_code: 'd', user_code: 'U', verification_uri: 'https://www.twitch.tv/activate?device-code=U' });
    await expect(auth.startDeviceAuthorization(['chat:read'])).resolves.toEqual({
      deviceCode: 'd', userCode: 'U', verificationUri: 'https://www.twitch.tv/activate?device-code=U', expiresInMs: 1_800_000, intervalMs: 5_000,
    });
  });

  it('rejects an incomplete answer or an activation page that is not https', async () => {
    answerDevice({ device_code: 'd', verification_uri: 'https://www.twitch.tv/activate' });
    await expect(auth.startDeviceAuthorization([])).rejects.toThrow('Twitch did not give a login code. Try again.');
    answerDevice({ device_code: 'd', user_code: 'U', verification_uri: 'javascript:alert(1)' });
    await expect(auth.startDeviceAuthorization([])).rejects.toThrow('Twitch did not give a login code. Try again.');
  });

  it('tells a refusal from a Twitch that did not answer', async () => {
    twitch.answer('device-x', { refused: 'invalid device code' });
    await expect(auth.pollDeviceAuthorization('device-x', [])).resolves.toEqual({ status: 'refused', reason: 'invalid device code' });
    twitch.answer('device-x', 'unavailable');
    await expect(auth.pollDeviceAuthorization('device-x', [])).resolves.toEqual({ status: 'unavailable' });
    await expect(auth.pollDeviceAuthorization('device-y', [])).resolves.toEqual({ status: 'pending' });
  });
});
