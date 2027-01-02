import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isInternalAddress } from '../../../apps/server/src/services/internalAddresses';

let server: Server;
let port: number;

beforeAll(async () => {
  server = createServer((_request, response) => response.end('inside'));
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  port = (server.address() as AddressInfo).port;
});

afterAll(() => { server.close(); });

const client = async (redirectUri: string) => {
  vi.stubEnv('LOGIN_REDIRECT_URI', redirectUri);
  vi.resetModules();
  const { createAxiosHttpClient } = await import('../../../apps/server/src/services/httpClient');
  return (url: string) => createAxiosHttpClient().request({ method: 'GET', url, headers: {}, timeoutMs: 2_000, maxBytes: 1_000 });
};

describe('requests of commands, events, and the AI', () => {
  it('reach this computer when the server is used on it', async () => {
    const request = await client('http://localhost:6789/auth/twitch/callback');
    for (const host of ['127.0.0.1', 'localhost']) {
      await expect(request(`http://${host}:${port}/`)).resolves.toMatchObject({ status: 200, data: 'inside' });
    }
  });

  it('never reach the inside of a published server', async () => {
    const request = await client('https://bot.example.com/auth/twitch/callback');
    for (const url of [
      `http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::1]:${port}/`, `http://2130706433:${port}/`,
      'data:text/plain,inside', 'not a url',
    ]) await expect(request(url), url).rejects.toThrow('Request failed');
  });

  it('tells the addresses of this computer and of private networks from public ones', () => {
    for (const address of [
      '127.0.0.1', '0.0.0.0', '10.1.2.3', '172.31.0.1', '192.168.0.5', '169.254.169.254', '100.64.0.1', '224.0.0.1',
      '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:c0a8:1', '64:ff9b::7f00:1', '2002:7f00:1::',
    ]) expect(isInternalAddress(address), address).toBe(true);
    for (const address of ['8.8.8.8', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) {
      expect(isInternalAddress(address), address).toBe(false);
    }
  });
});
