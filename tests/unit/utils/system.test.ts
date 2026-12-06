import { afterEach, describe, expect, it, vi } from 'vitest';

const exec = vi.hoisted(() => vi.fn());
vi.mock('child_process', () => ({ exec, default: { exec } }));

import { delay } from '@twitch-bot/core/utils/system';
import { openBrowser } from '@twitch-bot/twitch/browser';

const setPlatform = (platform: typeof process.platform) => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform);
};

describe('openBrowser', () => {
  afterEach(() => exec.mockReset());

  it.each([
    ['win32', 'start "" "https://example.com/a?b=1"'],
    ['darwin', 'open "https://example.com/a?b=1"'],
    ['linux', 'xdg-open "https://example.com/a?b=1"'],
  ] as const)('uses the %s opener', (platform, command) => {
    setPlatform(platform);
    openBrowser('https://example.com/a?b=1');
    expect(exec).toHaveBeenCalledWith(command, expect.any(Function));
  });

  it('reports a failed command by throwing from the callback', () => {
    setPlatform('linux');
    openBrowser('https://example.com');
    const callback = exec.mock.calls[0][1] as (error: Error | null, stderr?: string) => void;
    expect(() => callback(new Error('no browser'))).toThrow('no browser');
  });

  it('treats output on stderr as a failure', () => {
    setPlatform('linux');
    openBrowser('https://example.com');
    const callback = exec.mock.calls[0][1] as (error: Error | null, stderr?: string) => void;
    expect(() => callback(null, 'something went wrong')).toThrow('something went wrong');
    expect(() => callback(null, '')).not.toThrow();
  });
});

describe('delay', () => {
  afterEach(() => vi.useRealTimers());

  it('resolves only after the given milliseconds', async () => {
    vi.useFakeTimers();
    let resolved = false;
    const promise = delay(1_000).then(() => { resolved = true; });

    await vi.advanceTimersByTimeAsync(999);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(resolved).toBe(true);
  });
});
