import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunningApplication } from '../../../apps/server/src/index';
import { inactiveTelemetry, type ServerTelemetry } from '../../../apps/server/src/services/telemetry';
import { bootApp, execute, getBootedRepos, OWNER_USER_ID, query } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import { createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv } from '../../helpers/server';

const network = useMockNetwork();
const supervisor = createSupervisorMock();
const VERSION = '2026-12-11';
const OVERLAY_TOKEN = 'o'.repeat(43);

let application: RunningApplication | undefined;
let url: string;
let telemetry: ServerTelemetry & { active: boolean };

/** Telemetry that records what it would send; it sends while `active`. */
const fakeTelemetry = () => {
  const fake = {
    ...inactiveTelemetry,
    active: true,
    track: vi.fn(),
    captureError: vi.fn(),
    refreshConsent: vi.fn(async () => fake.active),
    isActive: () => fake.active,
    installationId: () => 'install-1',
  };
  return fake;
};

const telemetryId = async () => (await query<{ telemetry_id: string }>('SELECT telemetry_id FROM "user" WHERE id = ?', [OWNER_USER_ID]))[0].telemetry_id;

beforeEach(async () => {
  stubServerEnv();
  vi.stubEnv('TELEMETRY_KEY', 'phc_test');
  await bootApp();
  await execute('UPDATE overlay SET token = ? WHERE user_id = ?', [OVERLAY_TOKEN, OWNER_USER_ID]);
  mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' } });
  telemetry = fakeTelemetry();
  ({ application, url } = await startTestServer(supervisor, { telemetry }));
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
});

describe('terms and statistics of an account', () => {
  it('starts without accepted terms and with statistics on, and accepts a version with the switch', async () => {
    const cookie = await panelLogin(url, 'streamer');
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({ body: { user: { termsAcceptedVersion: null, shareStats: true } } });

    await expect(request(url, '/api/session/terms', { method: 'PUT', cookie, body: { version: VERSION, shareStats: false } }))
      .resolves.toMatchObject({ status: 200, body: { termsAcceptedVersion: VERSION, shareStats: false } });
    expect(telemetry.refreshConsent).toHaveBeenCalled();
    expect(telemetry.track).toHaveBeenCalledWith('terms_accepted', { version: VERSION, share_stats: false, channel_id: await telemetryId(), platform: 'twitch' });
    await expect(request(url, '/api/session', { cookie })).resolves.toMatchObject({ body: { user: { termsAcceptedVersion: VERSION, shareStats: false } } });

    await expect(request(url, '/api/session/terms', { method: 'PUT', cookie, body: { version: 'latest', shareStats: true } }))
      .resolves.toMatchObject({ status: 400, body: { message: 'The version of the terms is not valid.' } });
    await expect(request(url, '/api/session/terms', { method: 'PUT', body: { version: VERSION, shareStats: true } })).resolves.toMatchObject({ status: 401 });
  });

  it('sends that statistics were turned off, once, before turning them off', async () => {
    const cookie = await panelLogin(url, 'streamer');
    await expect(request(url, '/api/session/share-stats', { method: 'PUT', cookie, body: { shareStats: false } }))
      .resolves.toMatchObject({ status: 200, body: { shareStats: false } });
    await request(url, '/api/session/share-stats', { method: 'PUT', cookie, body: { shareStats: false } });
    expect(telemetry.track).toHaveBeenCalledExactlyOnceWith('stats_disabled', { scope: 'account', channel_id: await telemetryId(), platform: 'twitch' });
    await expect(request(url, '/api/session/share-stats', { method: 'PUT', cookie, body: { shareStats: 'no' } })).resolves.toMatchObject({ status: 400 });
  });

  it('gives the panel its telemetry settings only when the installation sends and the account accepted and shares', async () => {
    const cookie = await panelLogin(url, 'streamer');
    await expect(request(url, '/api/session/telemetry', { cookie })).resolves.toMatchObject({ body: { enabled: false } });
    await request(url, '/api/session/terms', { method: 'PUT', cookie, body: { version: VERSION, shareStats: true } });
    await expect(request(url, '/api/session/telemetry', { cookie })).resolves.toMatchObject({
      status: 200,
      body: { enabled: true, key: 'phc_test', host: 'https://eu.i.posthog.com', installationId: 'install-1', accountId: await telemetryId() },
    });
    await request(url, '/api/session/share-stats', { method: 'PUT', cookie, body: { shareStats: false } });
    await expect(request(url, '/api/session/telemetry', { cookie })).resolves.toMatchObject({ body: { enabled: false } });
    await request(url, '/api/session/share-stats', { method: 'PUT', cookie, body: { shareStats: true } });
    telemetry.active = false;
    await expect(request(url, '/api/session/telemetry', { cookie })).resolves.toMatchObject({ body: { enabled: false } });
  });
});

describe('overlay errors', () => {
  const report = { name: 'TypeError', message: `failed at /overlay/${OVERLAY_TOKEN}/config`, stack: `TypeError: x\n    at http://localhost/overlay/${OVERLAY_TOKEN}:1:2`, source: 'config' };

  it('reports an overlay\'s error without its token, once every 10 seconds', async () => {
    await expect(request(url, `/overlay/${OVERLAY_TOKEN}/errors`, { method: 'POST', body: report })).resolves.toMatchObject({ status: 204 });
    await request(url, `/overlay/${OVERLAY_TOKEN}/errors`, { method: 'POST', body: report });
    expect(telemetry.captureError).toHaveBeenCalledOnce();
    const [error, context] = vi.mocked(telemetry.captureError).mock.calls[0];
    expect(context).toEqual({ source: 'overlay', overlay_source: 'config' });
    expect((error as Error).name).toBe('TypeError');
    expect(`${(error as Error).message}\n${(error as Error).stack}`).not.toContain(OVERLAY_TOKEN);
  });

  it('reports nothing of a channel that does not share, of an unknown token, or while telemetry does not send', async () => {
    await expect(request(url, `/overlay/${'x'.repeat(43)}/errors`, { method: 'POST', body: report })).resolves.toMatchObject({ status: 204 });
    await getBootedRepos().telemetry.setAccountConsent(OWNER_USER_ID, { shareStats: false });
    await request(url, `/overlay/${OVERLAY_TOKEN}/errors`, { method: 'POST', body: report });
    await getBootedRepos().telemetry.setAccountConsent(OWNER_USER_ID, { shareStats: true });
    telemetry.active = false;
    await request(url, `/overlay/${OVERLAY_TOKEN}/errors`, { method: 'POST', body: report });
    expect(telemetry.captureError).not.toHaveBeenCalled();
    await expect(request(url, `/overlay/${OVERLAY_TOKEN}/errors`, { method: 'POST', body: { message: 'x'.repeat(2000), source: 'error' } }))
      .resolves.toMatchObject({ status: 400 });
  });
});
