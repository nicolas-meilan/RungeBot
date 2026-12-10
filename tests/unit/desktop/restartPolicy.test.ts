import { describe, expect, it } from 'vitest';
import { createRestartPolicy } from '../../../apps/desktop/src/restartPolicy';

describe('createRestartPolicy', () => {
  it('allows three restarts in a minute and then gives up until the oldest is a minute old', () => {
    let time = 0;
    const policy = createRestartPolicy({ now: () => time });
    expect(policy.tryRestart()).toBe(true);
    time = 10_000;
    expect(policy.tryRestart()).toBe(true);
    time = 20_000;
    expect(policy.tryRestart()).toBe(true);
    time = 59_999;
    expect(policy.tryRestart()).toBe(false);
    time = 60_000;
    expect(policy.tryRestart()).toBe(true);
    expect(policy.tryRestart()).toBe(false);
  });

  it('takes its limits as options', () => {
    let time = 0;
    const policy = createRestartPolicy({ maxRestarts: 1, windowMs: 1000, now: () => time });
    expect(policy.tryRestart()).toBe(true);
    expect(policy.tryRestart()).toBe(false);
    time = 1000;
    expect(policy.tryRestart()).toBe(true);
  });
});
