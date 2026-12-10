import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createServerHost,
  ServerStartCancelled,
  ServerStartFailed,
  type ServerChild,
} from '../../../apps/desktop/src/serverHost';

/** A server process the test drives by hand. */
const fakeChild = () => {
  const listeners = { message: [] as ((message: unknown) => void)[], exit: [] as ((code: number) => void)[] };
  const sent: unknown[] = [];
  let killed = false;
  const child: ServerChild = {
    send: (message) => { sent.push(message); },
    onMessage: (listener) => { listeners.message.push(listener); },
    onExit: (listener) => { listeners.exit.push(listener); },
    kill: () => {
      killed = true;
      listeners.exit.forEach((listener) => listener(-1));
    },
  };
  return {
    child,
    sent,
    killed: () => killed,
    emit: (message: unknown) => listeners.message.forEach((listener) => listener(message)),
    exit: (code: number) => listeners.exit.forEach((listener) => listener(code)),
  };
};

const hostWith = (...children: ReturnType<typeof fakeChild>[]) => {
  const queue = [...children];
  return createServerHost(() => {
    const next = queue.shift();
    if (!next) throw new Error('No more fake children.');
    return next.child;
  });
};

afterEach(() => { vi.useRealTimers(); });

describe('createServerHost', () => {
  it('resolves with ready, ignores unknown messages, and stops with a shutdown', async () => {
    const process = fakeChild();
    const host = hostWith(process);
    const started = host.start();
    process.emit({ type: 'hello' });
    process.emit({ type: 'ready', url: 'http://localhost:6789', channels: ['streamer'] });
    await expect(started).resolves.toEqual({ url: 'http://localhost:6789', channels: ['streamer'] });

    const crash = vi.fn();
    host.onCrash(crash);
    const stopped = host.stop(10_000);
    expect(process.sent).toEqual([{ type: 'shutdown' }]);
    process.emit({ type: 'stopped' });
    process.exit(0);
    await stopped;
    expect(crash).not.toHaveBeenCalled();
    await host.stop(10_000);
    expect(process.sent).toHaveLength(1);
  });

  it('rejects with the reason the server gave, and does not report its exit as a crash', async () => {
    const process = fakeChild();
    const host = hostWith(process);
    const crash = vi.fn();
    host.onCrash(crash);
    const started = host.start();
    process.emit({ type: 'failed', reason: 'port-in-use', message: 'Port 6789 is already in use.' });
    process.exit(1);
    await expect(started).rejects.toEqual(new ServerStartFailed('port-in-use', 'Port 6789 is already in use.'));
    await expect(started).rejects.toMatchObject({ reason: 'port-in-use' });
    expect(crash).not.toHaveBeenCalled();
  });

  it('rejects when the server exits before ready, and lets a new one start', async () => {
    const first = fakeChild();
    const second = fakeChild();
    const host = hostWith(first, second);
    const started = host.start();
    first.exit(3);
    await expect(started).rejects.toMatchObject({ reason: 'unknown', message: expect.stringContaining('exit code 3') });

    const again = host.start();
    second.emit({ type: 'ready', channels: [] });
    await expect(again).resolves.toEqual({ url: undefined, channels: [] });
  });

  it('reports a crash after ready and lets a new one start', async () => {
    const first = fakeChild();
    const second = fakeChild();
    const host = hostWith(first, second);
    const crash = vi.fn();
    host.onCrash(crash);
    const started = host.start();
    first.emit({ type: 'ready', channels: [] });
    await started;
    first.exit(255);
    expect(crash).toHaveBeenCalledWith(255);

    const again = host.start();
    second.emit({ type: 'ready', channels: [] });
    await expect(again).resolves.toBeDefined();
  });

  it('refuses a second start while one runs', async () => {
    const process = fakeChild();
    const host = hostWith(process);
    void host.start();
    await expect(host.start()).rejects.toThrow(/already running/);
  });

  it('cancels a start when stop() runs before ready', async () => {
    const process = fakeChild();
    const host = hostWith(process);
    const started = host.start();
    const stopped = host.stop(10_000);
    process.exit(0);
    await expect(started).rejects.toBeInstanceOf(ServerStartCancelled);
    await stopped;
  });

  it('kills a server that does not stop in time', async () => {
    vi.useFakeTimers();
    const process = fakeChild();
    const host = hostWith(process);
    const started = host.start();
    process.emit({ type: 'ready', channels: [] });
    await started;
    const stopped = host.stop(10_000);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(process.killed()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await stopped;
    expect(process.killed()).toBe(true);
  });
});
