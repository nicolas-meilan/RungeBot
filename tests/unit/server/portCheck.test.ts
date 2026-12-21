import net, { type AddressInfo, type Server } from 'net';
import { afterEach, describe, expect, it } from 'vitest';
import { waitForFreePort } from '../../../apps/server/src/portCheck';

const servers: Server[] = [];

/** Another program listening on `host`; port 0 picks a free one. */
const listen = async (host: string, port = 0): Promise<{ port: number; close: () => Promise<void> }> => {
  const server = net.createServer();
  servers.push(server);
  await new Promise<void>((resolve) => { server.listen(port, host, resolve); });
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise((resolve) => { server.close(() => resolve()); }),
  };
};

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => { server.close(resolve); })));
});

describe('waitForFreePort', () => {
  it.each(['127.0.0.1', '0.0.0.0'])('answers at once for a free port on %s, and leaves it free', async (host) => {
    const other = await listen(host);
    await other.close();
    const started = Date.now();
    expect(await waitForFreePort(other.port, host)).toBe(true);
    expect(Date.now() - started).toBeLessThan(1_500);
    expect((await listen(host, other.port)).port).toBe(other.port);
  });

  // Windows lets both listen at once: only connecting tells.
  it.each([
    ['127.0.0.1', '127.0.0.1'],
    ['0.0.0.0', '127.0.0.1'],
    ['127.0.0.1', '0.0.0.0'],
    ['0.0.0.0', '0.0.0.0'],
  ])('finds a program on %s when the server would listen on %s', async (taken, host) => {
    const other = await listen(taken);
    expect(await waitForFreePort(other.port, host, 0)).toBe(false);
  });

  it('waits for a program that is closing', async () => {
    const other = await listen('127.0.0.1');
    setTimeout(() => { void other.close(); }, 300);
    expect(await waitForFreePort(other.port, '127.0.0.1', 5_000)).toBe(true);
  });
});
