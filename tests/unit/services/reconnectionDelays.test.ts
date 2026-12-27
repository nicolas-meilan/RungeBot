import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECONNECTION_DELAYS_MS, ReconnectionDelays, STABLE_CONNECTION_MS } from '@runge-bot/twitch/reconnectionDelays';

const LAST_STEP_MS = 60_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('ReconnectionDelays', () => {
  it.each([[0, 0.5], [0.5, 0.75], [1, 1]])('waits a random part of each step, from half to all of it (random %d)', (random, part) => {
    vi.spyOn(Math, 'random').mockReturnValue(random);
    const delays = new ReconnectionDelays();
    const steps = [...RECONNECTION_DELAYS_MS, LAST_STEP_MS, LAST_STEP_MS];
    expect(steps.map(() => delays.next())).toEqual(steps.map((step) => step * part));
  });

  it('spreads the channels that lose the connection at once over half of the step, at every step', () => {
    const channels = Array.from({ length: 1_000 }, () => new ReconnectionDelays());
    for (const step of [...RECONNECTION_DELAYS_MS, LAST_STEP_MS]) {
      const waits = channels.map((delays) => delays.next());
      expect(Math.min(...waits)).toBeGreaterThanOrEqual(step / 2);
      expect(Math.max(...waits)).toBeLessThanOrEqual(step);
      // Ten equal parts of the time: about 100 channels in each, never most of them together.
      const parts = Array(10).fill(0) as number[];
      for (const wait of waits) parts[Math.min(9, Math.floor((wait - step / 2) / (step / 20)))] += 1;
      expect(Math.min(...parts)).toBeGreaterThan(40);
      expect(Math.max(...parts)).toBeLessThan(180);
    }
  });

  it('starts over only after a connection that lasted', () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const delays = new ReconnectionDelays();
    expect([delays.next(), delays.next()]).toEqual([1_000, 2_000]);

    delays.connected();
    vi.advanceTimersByTime(STABLE_CONNECTION_MS - 1);
    expect(delays.next()).toBe(5_000);

    delays.connected();
    vi.advanceTimersByTime(STABLE_CONNECTION_MS - 1);
    // Another welcome of the same connection does not count its time again.
    delays.connected();
    vi.advanceTimersByTime(1);
    expect(delays.next()).toBe(1_000);
  });
});
