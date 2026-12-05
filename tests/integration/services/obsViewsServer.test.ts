import fs from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import logger from '../../../src/utils/logger';

let servers: http.Server[];

const TOKEN = 't'.repeat(43);
const channels = {
  getChannelIdByOverlayToken: vi.fn(async (token: string) => (token === TOKEN ? 1 : undefined)),
};

beforeEach(async () => {
  vi.resetModules();
  servers = [];
  const createServer = http.createServer.bind(http);
  vi.spyOn(http, 'createServer').mockImplementation(((...args: Parameters<typeof http.createServer>) => {
    const server = createServer(...args);
    servers.push(server);
    return server;
  }) as typeof http.createServer);
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.error).mockClear();
});

afterEach(async () => {
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
});

const start = async () => {
  const { default: startObsViewsServer } = await import('../../../src/services/obsViewsServer');
  startObsViewsServer(channels);
  await vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith('Obs views server running'));
  const { port } = servers[0].address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
};

describe('OBS views server', () => {
  it('serves the overlay of a known token with every placeholder replaced', async () => {
    const url = await start();
    const response = await fetch(`${url}/overlay/${TOKEN}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html');
    const html = await response.text();
    expect(html).not.toMatch(/__(WEBSOCKET_URL|OBS_VIEWS_WS_URL|OBS_CLIPS_FONT_NAME|OBS_OFFLINE_SCENE_NAME|OBS_COUNTDOWN_URL|VALORANT_RANDOM_PICKER_URL|PASSWORD|AITUM_DENY_LIST)__/);
    expect(html).toContain(`'ws://localhost:1234/events/${TOKEN}'`);
    expect(html).not.toContain('ws.send(');
    for (const value of ['ws://obs.test', 'Test Font', 'https://countdown.test', 'https://valorant.test', 'overlay-secret', 'deny-a,deny-b']) {
      expect(html).toContain(value);
    }
  });

  it.each([
    ['an unknown token', `/overlay/${'u'.repeat(43)}`],
    ['the root', '/'],
    ['no token', '/overlay/'],
    ['any other path', '/other'],
  ])('answers 404 for %s', async (_case, path) => {
    const url = await start();
    const response = await fetch(`${url}${path}`);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Page not found');
  });

  it('answers 500 when the token cannot be looked up', async () => {
    const url = await start();
    channels.getChannelIdByOverlayToken.mockRejectedValueOnce(new Error('db down'));
    const response = await fetch(`${url}/overlay/${TOKEN}`);
    expect(response.status).toBe(500);
    expect(logger.error).toHaveBeenCalledWith('Could not look up the overlay token:', 'db down');
  });

  it('builds the overlay page URL of a token', async () => {
    const { getOverlayPageUrl } = await import('../../../src/services/obsViewsServer');
    expect(getOverlayPageUrl(TOKEN)).toBe(`http://localhost:<OBS_VIEWS_PORT>/overlay/${TOKEN}`);
  });

  it('answers 500 when the overlay file cannot be read', async () => {
    const url = await start();
    vi.spyOn(fs, 'readFile').mockImplementation(((_path: string, _encoding: string, callback: (error: Error) => void) => {
      callback(new Error('missing'));
    }) as unknown as typeof fs.readFile);
    const response = await fetch(`${url}/overlay/${TOKEN}`);
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('Error reading the HTML file');
  });

  it('logs when the server cannot be created', async () => {
    vi.mocked(http.createServer).mockImplementationOnce(() => { throw new Error('no sockets'); });
    const { default: startObsViewsServer } = await import('../../../src/services/obsViewsServer');
    startObsViewsServer(channels);
    expect(logger.error).toHaveBeenCalledWith('Error starting obs views server');
  });

  it('returns the server so it can be closed, or nothing when it could not start', async () => {
    const { default: startObsViewsServer } = await import('../../../src/services/obsViewsServer');
    expect(startObsViewsServer(channels)).toBe(servers[0]);
    vi.mocked(http.createServer).mockImplementationOnce(() => { throw new Error('no sockets'); });
    expect(startObsViewsServer(channels)).toBeUndefined();
  });
});

