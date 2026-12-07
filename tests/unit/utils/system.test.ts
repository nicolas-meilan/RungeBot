import { afterEach, describe, expect, it, vi } from 'vitest';
import { delay } from '@runge-bot/core/utils/system';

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
