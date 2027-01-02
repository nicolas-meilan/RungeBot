import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '@runge-bot/core/utils/logger';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { RunningApplication } from '../../../apps/server/src/index';

const TOKEN = 't'.repeat(43);
const getChannelIdByOverlayToken = vi.fn();
const repos = {
  chatCommands: { initializeChatCommandRuntime: vi.fn() },
  music: { pauseAll: async () => undefined },
  giveaways: { getActiveChannels: async () => [] },
  channels: { getChannelIdByOverlayToken, getOverlayToken: async () => TOKEN },
} as unknown as Repositories;

let application: RunningApplication | undefined;
let overlayDir: string;

beforeEach(() => {
  vi.resetModules();
  overlayDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rungebot-overlay-page-'));
  fs.writeFileSync(path.join(overlayDir, 'index.html'), '<!doctype html><html><head></head><body><main id="overlay"></main></body></html>');
  vi.doMock('@runge-bot/config/paths', async (importOriginal) => ({
    ...await importOriginal<typeof import('@runge-bot/config/paths')>(),
    getOverlayAppDir: () => overlayDir,
  }));
  vi.stubEnv('PORT', '0');
  vi.stubEnv('SERVER_MODE', 'api');
  getChannelIdByOverlayToken.mockReset();
  getChannelIdByOverlayToken.mockImplementation(async (token: string) => (token === TOKEN ? 1 : undefined));
  vi.mocked(logger.error).mockClear();
});

afterEach(async () => {
  await application?.stop();
  application = undefined;
  vi.doUnmock('@runge-bot/config/paths');
  fs.rmSync(overlayDir, { recursive: true, force: true });
});

const start = async (): Promise<string> => {
  const { startApplication } = await import('../../../apps/server/src/index');
  application = await startApplication(repos);
  return application.url!;
};

describe('overlay page', () => {
  it('serves the app runtime with the events URL and token config endpoint', async () => {
    const url = await start();
    const response = await fetch(`${url}/overlay/${TOKEN}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const html = await response.text();
    expect(html).toContain(`"eventsUrl":"ws://localhost:1234/events/${TOKEN}"`);
    expect(html).toContain(`"configUrl":"/overlay/${TOKEN}/config"`);
    expect(html).toContain(`"errorsUrl":"/overlay/${TOKEN}/errors"`);
    expect(html).not.toContain('overlay-secret');
  });

  it('serves hashed runtime assets and the SPA entry under /overlay-app', async () => {
    fs.mkdirSync(path.join(overlayDir, 'assets'));
    fs.writeFileSync(path.join(overlayDir, 'assets', 'runtime-abc.js'), 'globalThis.overlayRuntime = true;');
    const url = await start();
    const asset = await fetch(`${url}/overlay-app/assets/runtime-abc.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect(await asset.text()).toContain('overlayRuntime = true');

    const nestedRoute = await fetch(`${url}/overlay-app/editor`);
    expect(nestedRoute.status).toBe(200);
    expect(nestedRoute.headers.get('cache-control')).toBe('no-cache');
    expect(await nestedRoute.text()).toContain('<main id="overlay"></main>');
  });

  it('points the overlay to the events WebSocket of the host it was requested from without BOT_EVENTS_URL', async () => {
    vi.stubEnv('BOT_EVENTS_URL', '');
    const url = await start();
    const html = await (await fetch(`${url.replace('localhost', '127.0.0.1')}/overlay/${TOKEN}`)).text();
    expect(html).toContain(`"eventsUrl":"${url.replace('http://localhost', 'ws://127.0.0.1')}/events/${TOKEN}"`);
  });

  it('moves a source of 127.0.0.1 to localhost, where YouTube plays every video, but not the preview of the panel', async () => {
    const url = await start();
    const open = (address: string, destination: string) => fetch(`${address}/overlay/${TOKEN}?source=music`, {
      headers: { 'Sec-Fetch-Dest': destination }, redirect: 'manual',
    });
    const loopback = url.replace('localhost', '127.0.0.1');
    const moved = await open(loopback, 'document');
    expect(moved.status).toBe(302);
    expect(moved.headers.get('location')).toBe(`${url}/overlay/${TOKEN}?source=music`);
    expect((await open(loopback, 'iframe')).status).toBe(200);
    expect((await open(url, 'document')).status).toBe(200);

    const { getOverlayPageUrlFor } = await import('../../../apps/server/src/modules/api/overlayPage');
    expect(getOverlayPageUrlFor(TOKEN, '127.0.0.1:6789')).toBe(`http://localhost:6789/overlay/${TOKEN}`);
    expect(getOverlayPageUrlFor(TOKEN, '192.168.0.5:6789')).toBe(`http://192.168.0.5:6789/overlay/${TOKEN}`);
  });

  it.each([
    ['an unknown token', `/overlay/${'u'.repeat(43)}`],
    ['no token', '/overlay/'],
  ])('answers 404 for %s', async (_case, path) => {
    const url = await start();
    const response = await fetch(`${url}${path}`);
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toMatch(/^application\/json/);
  });

  it('answers 500 when the token cannot be looked up', async () => {
    const url = await start();
    getChannelIdByOverlayToken.mockRejectedValueOnce(new Error('db down'));
    const response = await fetch(`${url}/overlay/${TOKEN}`);
    expect(response.status).toBe(500);
    expect(logger.error).toHaveBeenCalledWith('Could not look up the overlay token:', 'db down');
  });

  it('answers 500 when the overlay file cannot be read', async () => {
    vi.doMock('@runge-bot/config/paths', async (importOriginal) => ({
      ...await importOriginal<typeof import('@runge-bot/config/paths')>(),
      getOverlayAppDir: () => path.join(overlayDir, 'missing'),
      getAssetPath: () => 'missing-overlay.html',
    }));
    const url = await start();
    const response = await fetch(`${url}/overlay/${TOKEN}`);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ message: 'Error reading the HTML file' });
  });
});

describe('overlay URLs', () => {
  it('builds the overlay page URL of a token on PORT', async () => {
    vi.stubEnv('PORT', '6789');
    const { getOverlayPageUrl } = await import('@runge-bot/config/overlayUrls');
    expect(getOverlayPageUrl(TOKEN)).toBe(`http://localhost:6789/overlay/${TOKEN}`);
  });

  it('uses the address of a published server, with wss behind HTTPS', async () => {
    vi.stubEnv('PORT', '6789');
    vi.stubEnv('BOT_EVENTS_URL', '');
    vi.stubEnv('LOGIN_REDIRECT_URI', 'https://bot.example.com/auth/twitch/callback');
    const { getOverlayPageUrl } = await import('@runge-bot/config/overlayUrls');
    const { getOverlayEventsUrl, getOverlayPageUrlFor } = await import('../../../apps/server/src/modules/api/overlayPage');
    expect(getOverlayPageUrl(TOKEN)).toBe(`https://bot.example.com/overlay/${TOKEN}`);
    expect(getOverlayPageUrlFor(TOKEN, 'localhost:6789')).toBe(`https://bot.example.com/overlay/${TOKEN}`);
    expect(getOverlayEventsUrl(TOKEN, 'localhost:6789')).toBe(`wss://bot.example.com/events/${TOKEN}`);
  });

  it.each([
    ['BOT_EVENTS_URL when it is set', 'ws://example.com:1234/', 'other:1', `ws://example.com:1234/events/${TOKEN}`],
    ['the request host', '', '127.0.0.1:5000', `ws://127.0.0.1:5000/events/${TOKEN}`],
    ['an IPv6 request host', '', '[::1]:5000', `ws://[::1]:5000/events/${TOKEN}`],
    ['localhost and PORT without a host', '', undefined, `ws://localhost:6789/events/${TOKEN}`],
    ['localhost and PORT for a host that is not one', '', `x'</script>`, `ws://localhost:6789/events/${TOKEN}`],
  ])('builds the events URL from %s', async (_case, botEventsUrl, host, expected) => {
    vi.stubEnv('PORT', '6789');
    vi.stubEnv('BOT_EVENTS_URL', botEventsUrl);
    const { getOverlayEventsUrl } = await import('../../../apps/server/src/modules/api/overlayPage');
    expect(getOverlayEventsUrl(TOKEN, host)).toBe(expected);
  });
});
