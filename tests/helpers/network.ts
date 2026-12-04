import net from 'net';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';

const isLocalRequest = (url: URL): boolean => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

export const useMockNetwork = () => {
  const server = setupServer();
  beforeAll(() => server.listen({
    onUnhandledFrame: ({ frame, defaults }) => {
      const { request } = frame.data as { request?: Request };
      if (request && isLocalRequest(new URL(request.url))) return;
      defaults.error();
    },
  }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
  return server;
};

export const getFreePort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.unref();
  server.on('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    server.close(() => resolve(port));
  });
});
