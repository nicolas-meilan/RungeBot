import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, execute, getBootedRepos, OWNER_USER_ID, query } from '../../helpers/app';
import {
  createServerTelemetry,
  type TelemetryAdapter,
  type TelemetryAdapterSettings,
} from '../../../apps/server/src/services/telemetry';

const CONFIG = { enabled: true, key: 'phc_test', host: 'https://eu.i.posthog.com' };

const fakeAdapter = () => {
  const adapter: TelemetryAdapter = { track: vi.fn(), captureError: vi.fn(), shutdown: vi.fn(async () => undefined) };
  const create = vi.fn((settings: TelemetryAdapterSettings) => {
    expect(settings).toMatchObject({ key: CONFIG.key, host: CONFIG.host });
    return adapter;
  });
  return { adapter, create };
};

const acceptTerms = () => execute('UPDATE "user" SET terms_accepted_version = ? WHERE id = ?', ['2026-12-11', OWNER_USER_ID]);

beforeEach(async () => {
  await bootApp();
});

describe('createServerTelemetry', () => {
  it('sends nothing and never creates the adapter without a key or with TELEMETRY=off', async () => {
    await acceptTerms();
    for (const config of [{ ...CONFIG, key: '' }, { ...CONFIG, enabled: false }]) {
      const { create } = fakeAdapter();
      const telemetry = createServerTelemetry(config, getBootedRepos(), create);
      await expect(telemetry.refreshConsent()).resolves.toBe(false);
      telemetry.track('app_started');
      telemetry.captureError(new Error('boom'));
      expect(create).not.toHaveBeenCalled();
      expect(telemetry.isActive()).toBe(false);
    }
  });

  it('sends nothing until an account accepts the terms, then sends with the installation ID', async () => {
    const { adapter, create } = fakeAdapter();
    const telemetry = createServerTelemetry(CONFIG, getBootedRepos(), create);
    telemetry.track('before_refresh');
    await expect(telemetry.refreshConsent()).resolves.toBe(false);
    telemetry.track('not_accepted');
    expect(create).not.toHaveBeenCalled();

    await acceptTerms();
    await expect(telemetry.refreshConsent()).resolves.toBe(true);
    telemetry.track('app_started', { mode: 'web' });
    const error = new Error('boom');
    telemetry.captureError(error, { source: 'server' });

    const installationId = await getBootedRepos().telemetry.getInstallationId();
    expect(create).toHaveBeenCalledExactlyOnceWith({ key: CONFIG.key, host: CONFIG.host, installationId, knownValues: expect.any(Function) });
    expect(telemetry.installationId()).toBe(installationId);
    expect(create.mock.calls[0][0].knownValues()).toEqual(expect.arrayContaining(['streamer', 'botty']));
    expect(adapter.track).toHaveBeenCalledExactlyOnceWith('app_started', { mode: 'web' });
    expect(adapter.captureError).toHaveBeenCalledExactlyOnceWith(error, { source: 'server' });
  });

  it('stops when no account keeps an acceptance, and never throws', async () => {
    const { adapter, create } = fakeAdapter();
    const telemetry = createServerTelemetry(CONFIG, getBootedRepos(), create);
    await acceptTerms();
    await telemetry.refreshConsent();
    vi.mocked(adapter.track).mockImplementation(() => {
      throw new Error('network');
    });
    expect(() => telemetry.track('x')).not.toThrow();

    await execute('UPDATE "user" SET terms_accepted_version = NULL');
    await expect(telemetry.refreshConsent()).resolves.toBe(false);
    telemetry.track('after');
    expect(adapter.track).toHaveBeenCalledTimes(1);

    const failing = createServerTelemetry(CONFIG, {
      telemetry: {
        hasAcceptedTerms: () => Promise.reject(new Error('db')),
        getInstallationId: () => Promise.resolve('x'),
        getAccountNames: () => Promise.resolve([]),
      },
    }, create);
    await expect(failing.refreshConsent()).resolves.toBe(false);
  });

  it('reads the installation ID while not allowed, and after shutdown flushes once and sends nothing more', async () => {
    const { adapter, create } = fakeAdapter();
    const telemetry = createServerTelemetry(CONFIG, getBootedRepos(), create);
    await telemetry.refreshConsent();
    expect(telemetry.installationId()).toBe(await getBootedRepos().telemetry.getInstallationId());
    expect(telemetry.isActive()).toBe(false);

    await acceptTerms();
    await telemetry.refreshConsent();
    await telemetry.shutdown(500);
    expect(adapter.shutdown).toHaveBeenCalledExactlyOnceWith(500);
    telemetry.track('after_shutdown');
    await expect(telemetry.refreshConsent()).resolves.toBe(false);
    expect(adapter.track).not.toHaveBeenCalled();
    expect(telemetry.isActive()).toBe(false);
  });

  it('gives every new account its own telemetry ID', async () => {
    await getBootedRepos().users.ensureUser('3003', 'other');
    const values = (await query<{ telemetry_id: string }>('SELECT telemetry_id FROM "user"')).map(({ telemetry_id: id }) => id);
    expect(values.length).toBeGreaterThanOrEqual(3);
    expect(new Set(values).size).toBe(values.length);
  });
});
