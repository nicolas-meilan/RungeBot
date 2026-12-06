import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import { AppConfigError, getAppConfig, parseAppConfig } from '@twitch-bot/config/appConfig';
import { TEST_ENV } from '../../setup/env';

const REQUIRED_ENV = {
  CLIENT_ID: 'client',
  CLIENT_SECRET: 'secret',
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
  it('builds the configuration from the environment', () => {
    expect(parseAppConfig(TEST_ENV)).toEqual({
      environment: 'test',
      dataDir: '',
      encryptionKey: 'test-encryption-key-of-32-characters',
      twitch: {
        clientId: 'test-client-id',
        clientSecret: 'test-client-secret',
        loginRedirectUri: 'http://localhost:7788/auth/twitch/callback',
      },
      server: {
        port: 7788,
        mode: 'all',
      },
      overlay: {
        botEventsPassword: 'overlay-secret',
        botEventsUrl: 'ws://localhost:1234',
      },
      ai: {
        timeoutMs: 1000,
        logTokenUsage: false,
      },
    });
  });

  it('only needs the Twitch app and the encryption key, and uses defaults for the rest', () => {
    const config = parseAppConfig(REQUIRED_ENV);
    expect(config.twitch.loginRedirectUri).toBe('http://localhost:6789/auth/twitch/callback');
    expect(config.environment).toBe('');
    expect(config.dataDir).toBe('');
    expect(config.server).toEqual({ port: 6789, mode: 'all' });
    expect(config.overlay).toEqual({ botEventsPassword: '', botEventsUrl: '' });
    expect(config.ai).toEqual({ timeoutMs: 30_000, logTokenUsage: false });
  });

  it('converts ports, numbers, and booleans', () => {
    const config = parseAppConfig({
      ...REQUIRED_ENV,
      PORT: ' 8080 ',
      SERVER_MODE: 'api',
      AI_TIMEOUT_MS: '120000',
      AI_LOG_TOKEN_USAGE: 'true',
    });
    expect(config.twitch.loginRedirectUri).toBe('http://localhost:8080/auth/twitch/callback');
    expect(config.server).toEqual({ port: 8080, mode: 'api' });
    expect(config.ai.timeoutMs).toBe(120_000);
    expect(config.ai.logTokenUsage).toBe(true);
  });

  it('keeps a LOGIN_REDIRECT_URI that is set', () => {
    const config = parseAppConfig({ ...REQUIRED_ENV, LOGIN_REDIRECT_URI: 'https://example.com/redirect', PORT: '8080' });
    expect(config.twitch.loginRedirectUri).toBe('https://example.com/redirect');
  });

  it('treats blank values as missing', () => {
    expect(parseAppConfig({ ...REQUIRED_ENV, PORT: '', AI_TIMEOUT_MS: '  ' }).ai.timeoutMs).toBe(30_000);
    expect(parseError({ ...REQUIRED_ENV, CLIENT_ID: '   ' }).message).toContain('CLIENT_ID is required');
  });

  it.each([
    [{ ENCRYPTION_KEY: undefined }, 'ENCRYPTION_KEY is required'],
    [{ ENCRYPTION_KEY: 'k'.repeat(31) }, 'ENCRYPTION_KEY must have at least 32 characters'],
    [{ CLIENT_SECRET: undefined }, 'CLIENT_SECRET is required'],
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
    for (const name of ['ENCRYPTION_KEY', 'CLIENT_ID', 'CLIENT_SECRET']) {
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
    const fresh = await import('@twitch-bot/config/appConfig');
    const first = fresh.getAppConfig();
    vi.stubEnv('CLIENT_ID', 'changed');
    expect(fresh.getAppConfig()).toBe(first);
    expect(first.twitch.clientId).toBe('test-client-id');
    expect(dotenv.default.config).toHaveBeenCalledOnce();
    expect(dotenv.default.config).toHaveBeenCalledWith({ path: path.resolve(__dirname, '../../../.env') });
    expect(Object.isFrozen(first)).toBe(true);
  });

  it('throws on every call while the environment is invalid', async () => {
    vi.stubEnv('ENCRYPTION_KEY', '');
    vi.resetModules();
    const fresh = await import('@twitch-bot/config/appConfig');
    expect(() => fresh.getAppConfig()).toThrow('ENCRYPTION_KEY is required');
    expect(() => fresh.getAppConfig()).toThrow(fresh.AppConfigError);
  });

  it('is what the rest of the code reads', () => {
    expect(getAppConfig().twitch.clientId).toBe('test-client-id');
  });
});
