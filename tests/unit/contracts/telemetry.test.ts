import { describe, expect, it } from 'vitest';
import { createErrorDeduper, ERROR_REPEAT_MS, errorFingerprint } from '@runge-bot/contracts/telemetry';

const failAt = (message: string, line: number) => {
  const error = new Error(message);
  error.stack = `Error: ${message}\n    at work (server.js:${line}:1)\n    at main (server.js:1:1)`;
  return error;
};

describe('createErrorDeduper', () => {
  it('lets each error through once per hour', () => {
    let time = 0;
    const deduper = createErrorDeduper(() => time);
    expect(deduper.shouldSend(failAt('boom', 10))).toBe(true);
    expect(deduper.shouldSend(failAt('boom', 10))).toBe(false);
    expect(deduper.shouldSend(failAt('boom', 11))).toBe(true);
    expect(deduper.shouldSend(failAt('other', 10))).toBe(true);
    time += ERROR_REPEAT_MS - 1;
    expect(deduper.shouldSend(failAt('boom', 10))).toBe(false);
    time += 1;
    expect(deduper.shouldSend(failAt('boom', 10))).toBe(true);
  });

  it('tells values that are not errors apart by type and text', () => {
    expect(errorFingerprint('down')).not.toBe(errorFingerprint('up'));
    expect(errorFingerprint({ a: 1 })).toBe(errorFingerprint({ b: 2 }));
    const deduper = createErrorDeduper(() => 0);
    expect(deduper.shouldSend(undefined)).toBe(true);
    expect(deduper.shouldSend(undefined)).toBe(false);
  });
});
