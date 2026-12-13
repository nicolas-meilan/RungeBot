import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import { AppConfigError, getAppConfig, parseAppConfig } from '@runge-bot/config/appConfig';
import { TEST_ENV } from '../../setup/env';

const REQUIRED_ENV = {
  PRIVATE_CLIENT_ID: 'client',
  PRIVATE_CLIENT_SECRET: 'secret',
  ENCRYPTION_KEY: 'k'.repeat(32),
};

const parseError = (env: Record<string, string | undefined>): AppConfigError => {
  try {
    parseAppConfig(env);
  } catch (error) {
    if (error instanceof AppConfigError) return error;
    throw error;
  }
  throw new Error('The configuration was accepted.');
};

describe('parseAppConfig', () => {
  it('reads the telemetry switch, key, and host', () => {
    expect(parseAppConfig({ ...REQUIRED_ENV, TELEMETRY: 'off', TELEMETRY_KEY: ' phc_key ', TELEMETRY_HOST: 'https://example.com/' }).telemetry)
      .toEqual({ enabled: false, key: 'phc_key', host: 'https://example.com' });
    expect(parseAppConfig({ ...REQUIRED_ENV, TELEMETRY: ' ' }).telemetry.enabled).toBe(true);
    expect(parseError({ ...REQUIRED_ENV, TELEMETRY: 'maybe', TELEMETRY_HOST: 'nope' }).message)
      .toMatch(/TELEMETRY must be one of on, off[\s\S]*TELEMETRY_HOST must be a URL/);
  });

  it('reads how the desktop app was installed, when it says', () => {
    expect(parseAppConfig({ ...REQUIRED_ENV, TELEMETRY_DISTRIBUTION: 'portable' }).telemetry.distribution).toBe('portable');
    expect(parseAppConfig({ ...REQUIRED_ENV, TELEMETRY_DISTRIBUTION: 'store' }).telemetry.distribution).toBe('store');
    expect(parseAppConfig(REQUIRED_ENV).telemetry).not.toHaveProperty('distribution');
    expect(parseError({ ...REQUIRED_ENV, TELEMETRY_DISTRIBUTION: 'zip' }).message).toMatch(/TELEMETRY_DISTRIBUTION must be one of setup, portable, store, development/);
  });

  it('builds the configuration from the environment', () => {
    expect(parseAppConfig(TEST_ENV)).toEqual({
      dataDir: '',
      assetsDir: '',
      logFile: '',
      appVersion: '',
      encryptionKey: 'test-encryption-key-of-32-characters',
      distribution: 'server',
      twitch: {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
        loginRedirectUri: 'http://localhost:7788/auth/twitch/callback',
      },
      server: {
        port: 7788,
        host: '0.0.0.0',
        mode: 'all',
      },
      overlay: {
        botEventsUrl: 'ws://localhost:1234',
      },
      ai: {
        timeoutMs: 1000,
        logTokenUsage: false,
      },
      channels: {
        inactivityDays: 30,
      },
      telemetry: {
        enabled: true,
        key: '',
        host: 'https://eu.i.posthog.com',
      },
    });
  });

  it('only needs the Twitch app and the encryption key, and uses defaults for the rest', () => {
    const config = parseAppConfig(REQUIRED_ENV);
    expect(config.distribution).toBe('server');
    expect(config.twitch).toMatchObject({ clientId: 'client', clientSecret: 'secret' });
    expect(config.twitch.loginRedirectUri).toBe('http://localhost:6789/auth/twitch/callback');
    expect(config.dataDir).toBe('');
    expect(config.assetsDir).toBe('');
    expect(config.logFile).toBe('');
    expect(config.server).toEqual({ port: 6789, host: '0.0.0.0', mode: 'all' });
    expect(config.overlay).toEqual({ botEventsUrl: '' });
    expect(config.ai).toEqual({ timeoutMs: 30_000, logTokenUsage: false });
    expect(config.channels).toEqual({ inactivityDays: 30 });
  });

  it('reads the channel inactivity days, where 0 turns the pause off', () => {
    expect(parseAppConfig({ ...REQUIRED_ENV, CHANNEL_INACTIVITY_DAYS: ' 45 ' }).channels.inactivityDays).toBe(45);
    expect(parseAppConfig({ ...REQUIRED_ENV, CHANNEL_INACTIVITY_DAYS: '0' }).channels.inactivityDays).toBe(0);
    expect(parseError({ ...REQUIRED_ENV, CHANNEL_INACTIVITY_DAYS: '-1' }).message).toContain('CHANNEL_INACTIVITY_DAYS');
    expect(parseError({ ...REQUIRED_ENV, CHANNEL_INACTIVITY_DAYS: '1.5' }).message).toContain('CHANNEL_INACTIVITY_DAYS');
  });

  it('converts ports, numbers, and booleans', () => {
    const config = parseAppConfig({
      ...REQUIRED_ENV,
      PORT: ' 8080 ',
      HOST: ' 127.0.0.1 ',
      SERVER_MODE: 'api',
      AI_TIMEOUT_MS: '120000',
      AI_LOG_TOKEN_USAGE: 'true',
    });
    expect(config.twitch.loginRedirectUri).toBe('http://localhost:8080/auth/twitch/callback');
    expect(config.server).toEqual({ port: 8080, host: '127.0.0.1', mode: 'api' });
    expect(config.ai.timeoutMs).toBe(120_000);
    expect(config.ai.logTokenUsage).toBe(true);
  });

  it('uses the public Twitch app, without secret, on the desktop', () => {
    const config = parseAppConfig({ ENCRYPTION_KEY: 'k'.repeat(32), DISTRIBUTION: 'desktop', PUBLIC_CLIENT_ID: 'public', PRIVATE_CLIENT_SECRET: 'secret' });
    expect(config.distribution).toBe('desktop');
    expect(config.twitch.clientId).toBe('public');
    expect(config.twitch.clientSecret).toBeUndefined();
    expect(parseError({ ...REQUIRED_ENV, DISTRIBUTION: 'desktop' }).message).toContain('PUBLIC_CLIENT_ID is required');
  });

  it('keeps a LOGIN_REDIRECT_URI that is set', () => {
    const config = parseAppConfig({ ...REQUIRED_ENV, LOGIN_REDIRECT_URI: 'https://example.com/redirect', PORT: '8080' });
    expect(config.twitch.loginRedirectUri).toBe('https://example.com/redirect');
  });

  it('treats blank values as missing', () => {
    expect(parseAppConfig({ ...REQUIRED_ENV, PORT: '', AI_TIMEOUT_MS: '  ' }).ai.timeoutMs).toBe(30_000);
    expect(parseError({ ...REQUIRED_ENV, PRIVATE_CLIENT_ID: '   ' }).message).toContain('PRIVATE_CLIENT_ID is required');
  });

  it.each([
    [{ ENCRYPTION_KEY: undefined }, 'ENCRYPTION_KEY is required'],
    [{ ENCRYPTION_KEY: 'k'.repeat(31) }, 'ENCRYPTION_KEY must have at least 32 characters'],
    [{ PRIVATE_CLIENT_SECRET: undefined }, 'PRIVATE_CLIENT_SECRET is required'],
    [{ DISTRIBUTION: 'mobile' }, 'DISTRIBUTION must be one of server, desktop'],
    [{ LOGIN_REDIRECT_URI: 'not a url' }, 'LOGIN_REDIRECT_URI must be a URL'],
    [{ PORT: '70000' }, 'PORT must be a port number'],
    [{ SERVER_MODE: 'both' }, 'SERVER_MODE must be one of all, api, bot'],
    [{ AI_TIMEOUT_MS: 'soon' }, 'AI_TIMEOUT_MS must be a number'],
    [{ AI_LOG_TOKEN_USAGE: 'maybe' }, 'AI_LOG_TOKEN_USAGE must be true or false'],
  ])('rejects %j', (override, problem) => {
    const error = parseError({ ...REQUIRED_ENV, ...override });
    expect(error.message).toMatch(/^Invalid configuration\. Check your \.env file:\n/);
    expect(error.message).toContain(problem);
  });

  it('lists every invalid variable at once', () => {
    const { message } = parseError({});
    for (const name of ['ENCRYPTION_KEY', 'PRIVATE_CLIENT_ID', 'PRIVATE_CLIENT_SECRET']) {
      expect(message).toContain(`  - ${name} `);
    }
  });

  it('never shows the values in the error', () => {
    const { message } = parseError({
      ...REQUIRED_ENV,
      ENCRYPTION_KEY: 'weak-secret-value',
      PORT: 'port-secret-value',
      AI_LOG_TOKEN_USAGE: 'bool-secret-value',
    });
    expect(message).not.toContain('secret-value');
  });
});

describe('getAppConfig', () => {
  it('loads .env and validates the environment once', async () => {
    const dotenv = await import('dotenv');
    vi.mocked(dotenv.default.config).mockClear();
    vi.resetModules();
    const fresh = await import('@runge-bot/config/appConfig');
    const first = fresh.getAppConfig();
    vi.stubEnv('PRIVATE_CLIENT_ID', 'changed');
    expect(fresh.getAppConfig()).toBe(first);
    expect(first.twitch.clientId).toBe('test-client-id');
    expect(dotenv.default.config).toHaveBeenCalledOnce();
    expect(dotenv.default.config).toHaveBeenCalledWith({ path: path.resolve(__dirname, '../../../.env') });
    expect(Object.isFrozen(first)).toBe(true);
  });

  it('reads only the process environment after skipEnvFile()', async () => {
    const dotenv = await import('dotenv');
    vi.mocked(dotenv.default.config).mockClear();
    vi.resetModules();
    const fresh = await import('@runge-bot/config/appConfig');
    fresh.skipEnvFile();
    expect(fresh.getAppConfig().twitch.clientId).toBe('test-client-id');
    expect(dotenv.default.config).not.toHaveBeenCalled();
  });

  it('throws on every call while the environment is invalid', async () => {
    vi.stubEnv('ENCRYPTION_KEY', '');
    vi.resetModules();
    const fresh = await import('@runge-bot/config/appConfig');
    expect(() => fresh.getAppConfig()).toThrow('ENCRYPTION_KEY is required');
    expect(() => fresh.getAppConfig()).toThrow(fresh.AppConfigError);
  });

  it('is what the rest of the code reads', () => {
    expect(getAppConfig().twitch.clientId).toBe('test-client-id');
  });
});
