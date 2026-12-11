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
    const telemetry = { installationId: 'install-1', active: true };
    process.emit({ type: 'ready', url: 'http://localhost:6789', channels: ['streamer'], telemetry });
    await expect(started).resolves.toEqual({ url: 'http://localhost:6789', channels: ['streamer'], telemetry });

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

describe('requests and notices', () => {
  const readyHost = async () => {
    const process = fakeChild();
    const host = hostWith(process);
    const started = host.start();
    process.emit({ type: 'ready', channels: [] });
    await started;
    return { process, host };
  };

  it('is not ready before the server says so, and refuses requests then', async () => {
    const process = fakeChild();
    const host = hostWith(process);
    expect(host.isReady()).toBe(false);
    void host.start().catch(() => undefined);
    await expect(host.backup('manual')).rejects.toThrow('The server is not running.');
    expect(process.sent).toEqual([]);
  });

  it('matches each answer to its request by id', async () => {
    const { process, host } = await readyHost();
    expect(host.isReady()).toBe(true);
    const backup = host.backup('daily');
    const urls = host.overlayUrls();
    expect(process.sent).toEqual([{ type: 'backup', id: 1, label: 'daily' }, { type: 'overlay-urls', id: 2 }]);
    process.emit({ type: 'overlay-urls', id: 2, urls: [{ channel: 'streamer', url: 'http://localhost:6789/overlay/x' }] });
    process.emit({ type: 'backup-done', id: 1, file: 'C:\\data\\backup\\database.db' });
    await expect(backup).resolves.toBe('C:\\data\\backup\\database.db');
    await expect(urls).resolves.toEqual([{ channel: 'streamer', url: 'http://localhost:6789/overlay/x' }]);
  });

  it('rejects with the message of a failed request', async () => {
    const { process, host } = await readyHost();
    const backup = host.backup('manual');
    process.emit({ type: 'request-failed', id: 1, message: 'disk full' });
    await expect(backup).rejects.toThrow('disk full');
  });

  it('rejects pending requests when the server stops, and when it does not answer in time', async () => {
    vi.useFakeTimers();
    const { process, host } = await readyHost();
    const urls = host.overlayUrls();
    const urlsFailed = expect(urls).rejects.toThrow('did not answer');
    await vi.advanceTimersByTimeAsync(10_000);
    await urlsFailed;
    const backup = host.backup('manual');
    const stopping = host.stop(10_000);
    await expect(backup).rejects.toThrow('The server is stopping.');
    expect(host.isReady()).toBe(false);
    process.exit(0);
    await stopping;
  });

  it('passes the notices of a ready server, and rejects requests of a crashed one', async () => {
    const { process, host } = await readyHost();
    const notice = vi.fn();
    host.onNotice(notice);
    host.onCrash(() => undefined);
    process.emit({ type: 'notice', notice: { kind: 'channel-failed', channel: 'streamer' } });
    expect(notice).toHaveBeenCalledWith({ kind: 'channel-failed', channel: 'streamer' });
    const backup = host.backup('manual');
    process.exit(1);
    await expect(backup).rejects.toThrow('The server stopped.');
  });
});
