import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT_VERSION = (JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8')) as { version: string }).version;

beforeEach(() => { vi.resetModules(); });

describe('getAppVersion', () => {
  it('is the version of package.json by default', async () => {
    vi.stubEnv('APP_VERSION', '');
    const { getAppVersion } = await import('@runge-bot/config/appVersion');
    expect(getAppVersion()).toBe(ROOT_VERSION);
  });

  it('is APP_VERSION when set (the desktop app passes its own)', async () => {
    vi.stubEnv('APP_VERSION', '2.5.0');
    const { getAppVersion } = await import('@runge-bot/config/appVersion');
    expect(getAppVersion()).toBe('2.5.0');
  });
});
