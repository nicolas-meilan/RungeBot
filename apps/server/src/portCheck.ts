import net from 'net';

/** How long a start waits for a taken port: another RungeBot may still be closing. */
export const PORT_WAIT_MS = 3_000;
const RETRY_MS = 250;
const CONNECT_TIMEOUT_MS = 1_000;

const LOOPBACK = '127.0.0.1';
/** Hosts that answer at localhost: the wildcard addresses and the loopback ones. */
const LOCAL_HOSTS = new Set(['0.0.0.0', '::', LOOPBACK, '::1', 'localhost']);

/** Whether something accepts connections at localhost. */
const answersLocally = (port: number): Promise<boolean> => new Promise((resolve) => {
  const socket = net.connect({ port, host: LOOPBACK });
  const finish = (answers: boolean) => {
    socket.destroy();
    resolve(answers);
  };
  socket.setTimeout(CONNECT_TIMEOUT_MS, () => finish(false));
  socket.once('connect', () => finish(true));
  socket.once('error', () => finish(false));
});

/** Whether listening fails because the address is taken. Any other error is left for the real start to report. */
const isAddressTaken = (port: number, host: string): Promise<boolean> => new Promise((resolve) => {
  const probe = net.createServer();
  probe.once('error', (error: Error & { code?: string }) => resolve(error.code === 'EADDRINUSE'));
  probe.listen({ port, host, exclusive: true }, () => probe.close(() => resolve(false)));
});

/**
 * Whether another program uses the port. Listening is not enough to know: Windows lets one program listen on 0.0.0.0
 * (yarn start) and another on 127.0.0.1 (the desktop app) at once, and both bots would answer the chat.
 */
const isPortTaken = async (port: number, host: string): Promise<boolean> => (
  (LOCAL_HOSTS.has(host) && await answersLocally(port)) || isAddressTaken(port, host)
);

/** Waits up to `waitMs` for the port to be free. Resolves with whether it is. */
export const waitForFreePort = async (port: number, host: string, waitMs: number = PORT_WAIT_MS): Promise<boolean> => {
  const deadline = Date.now() + waitMs;
  while (await isPortTaken(port, host)) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => { setTimeout(resolve, RETRY_MS); });
  }
  return true;
};
