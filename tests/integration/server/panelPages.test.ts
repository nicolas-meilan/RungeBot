import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@runge-bot/core/utils/logger';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { RunningApplication } from '../../../apps/server/src/index';
import { isServerPath } from '../../../apps/server/src/modules/api/panelPages';

const INDEX = '<!doctype html><title>panel</title>';
const repos = {
  chatCommands: { initializeChatCommandRuntime: vi.fn() },
  music: { pauseAll: async () => undefined },
  giveaways: { getActiveChannels: async () => [] },
  channels: { getChannelIdByOverlayToken: async () => undefined },
} as unknown as Repositories;

let panelDir: string;
let application: RunningApplication | undefined;

beforeAll(() => {
  panelDir = mkdtempSync(path.join(os.tmpdir(), 'panel-'));
  mkdirSync(path.join(panelDir, 'assets'));
  writeFileSync(path.join(panelDir, 'index.html'), INDEX);
  writeFileSync(path.join(panelDir, 'assets', 'index-abc.js'), 'console.log(1);');
});

afterAll(() => rmSync(panelDir, { recursive: true, force: true }));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('PORT', '0');
  vi.stubEnv('SERVER_MODE', 'api');
  vi.mocked(logger.warn).mockClear();
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('@runge-bot/config/paths');
});

const start = async (dir = panelDir): Promise<string> => {
  vi.doMock('@runge-bot/config/paths', async (importOriginal) => ({
    ...await importOriginal<typeof import('@runge-bot/config/paths')>(),
    getPanelDir: () => dir,
  }));
  const { startApplication } = await import('../../../apps/server/src/index');
  application = await startApplication(repos);
  return application.url!;
};

describe('panel pages', () => {
  it('serves index.html at / and on the routes of the front', async () => {
    const url = await start();
    for (const route of ['/', '/channels/1', '/channels/1/commands?x=1']) {
      const response = await fetch(`${url}${route}`);
      expect(response.status, route).toBe(200);
      expect(response.headers.get('content-type')).toMatch(/^text\/html/);
      expect(response.headers.get('cache-control')).toBe('no-cache');
      expect(await response.text()).toBe(INDEX);
    }
  });

  it('serves the built assets with a long cache, and 404 for a missing one', async () => {
    const url = await start();
    const asset = await fetch(`${url}/assets/index-abc.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('content-type')).toMatch(/javascript/);
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${url}/assets/missing.js`)).status).toBe(404);
  });

  it('leaves the server paths to the server', async () => {
    const url = await start();
    expect(await (await fetch(`${url}/health`)).json()).toEqual({ status: 'ok', version: expect.any(String) });
    const api = await fetch(`${url}/api/session`);
    expect(api.status).toBe(401);
    expect(api.headers.get('content-type')).toMatch(/json/);
    expect((await fetch(`${url}/api/unknown`)).status).toBe(404);
    expect((await fetch(`${url}/overlay/unknown`)).status).toBe(404);
    expect((await fetch(`${url}/`, { method: 'POST' })).status).toBe(404);
  });

  it('starts without the build and says how to build it', async () => {
    const url = await start(path.join(panelDir, 'missing'));
    expect((await fetch(`${url}/`)).status).toBe(404);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('yarn build:web'));
  });

  it('knows which paths belong to the server', () => {
    expect(isServerPath('/api')).toBe(true);
    expect(isServerPath('/api/channels/1')).toBe(true);
    expect(isServerPath('/events/abc')).toBe(true);
    expect(isServerPath('/health')).toBe(true);
    expect(isServerPath('/apis')).toBe(false);
    expect(isServerPath('/channels/1')).toBe(false);
  });
});
