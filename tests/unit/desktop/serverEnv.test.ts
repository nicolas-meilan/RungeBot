import { describe, expect, it } from 'vitest';
import { buildServerEnv } from '../../../apps/desktop/src/serverEnv';

const options = {
  dataDir: 'C:\\Users\\me\\AppData\\Roaming\\RungeBot',
  assetsDir: 'C:\\Program Files\\RungeBot\\resources\\app.asar\\build\\assets',
  logFile: 'C:\\Users\\me\\AppData\\Roaming\\RungeBot\\logs\\server.log',
  publicClientId: 'public-id',
  encryptionKey: 'k'.repeat(64),
  port: 6789,
  appVersion: '1.2.3',
  telemetryKey: 'phc_project',
  telemetryDistribution: 'setup' as const,
  telemetryEnabled: true,
};

describe('buildServerEnv', () => {
  it('passes the system variables and builds the rest for the desktop distribution', () => {
    const env = buildServerEnv({
      Path: 'C:\\Windows',
      SystemRoot: 'C:\\Windows',
      TEMP: 'C:\\Temp',
      HOME: '/home/me',
      LANG: 'es_AR.UTF-8',
    }, options);
    expect(env).toEqual({
      Path: 'C:\\Windows',
      SystemRoot: 'C:\\Windows',
      TEMP: 'C:\\Temp',
      HOME: '/home/me',
      LANG: 'es_AR.UTF-8',
      DATA_DIR: options.dataDir,
      ASSETS_DIR: options.assetsDir,
      LOG_FILE: options.logFile,
      DISTRIBUTION: 'desktop',
      PUBLIC_CLIENT_ID: 'public-id',
      ENCRYPTION_KEY: options.encryptionKey,
      PORT: '6789',
      HOST: '127.0.0.1',
      APP_VERSION: '1.2.3',
      SERVER_MODE: 'all',
      TELEMETRY: 'on',
      TELEMETRY_KEY: 'phc_project',
      TELEMETRY_DISTRIBUTION: 'setup',
    });
  });

  it('turns the server\'s telemetry off with the installation\'s switch', () => {
    expect(buildServerEnv({ TELEMETRY: 'on' }, { ...options, telemetryEnabled: false }).TELEMETRY).toBe('off');
  });

  it('drops anything of the shell that could change how the server runs', () => {
    const env = buildServerEnv({
      SERVER_MODE: 'api',
      DATA_DIR: 'C:\\elsewhere',
      PRIVATE_CLIENT_SECRET: 'secret',
      LOGIN_REDIRECT_URI: 'https://evil.test',
      NODE_OPTIONS: '--require evil.js',
      ELECTRON_RUN_AS_NODE: '1',
      PORT: '1234',
      HOST: '0.0.0.0',
      TELEMETRY_KEY: 'phc_other',
      TELEMETRY_HOST: 'https://elsewhere.test',
      UNDEFINED: undefined,
    }, options);
    expect(env.TELEMETRY_KEY).toBe('phc_project');
    expect(env.SERVER_MODE).toBe('all');
    expect(env.DATA_DIR).toBe(options.dataDir);
    expect(env.PORT).toBe('6789');
    expect(env.HOST).toBe('127.0.0.1');
    for (const name of ['PRIVATE_CLIENT_SECRET', 'TELEMETRY_HOST', 'LOGIN_REDIRECT_URI', 'NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE', 'UNDEFINED']) {
      expect(env).not.toHaveProperty(name);
    }
  });
});
