import { EventEmitter } from 'events';
import { describe, expect, it, vi } from 'vitest';
import logger from '@runge-bot/core/utils/logger';
import { installCrashReporting } from '../../../apps/server/src/services/crashReporting';
import { inactiveTelemetry, type ServerTelemetry } from '../../../apps/server/src/services/telemetry';

const fakeTelemetry = (): ServerTelemetry => ({
  ...inactiveTelemetry,
  captureError: vi.fn(),
  shutdown: vi.fn(async () => undefined),
});

describe('installCrashReporting', () => {
  it('logs and sends an uncaught exception, flushes, then exits with 1 once', async () => {
    const proc = new EventEmitter();
    const exit = vi.fn();
    const telemetry = fakeTelemetry();
    installCrashReporting(telemetry, { proc: proc as never, exit, flushTimeoutMs: 50 });
    const error = new Error('boom');
    proc.emit('uncaughtException', error, 'uncaughtException');
    proc.emit('uncaughtException', new Error('second'), 'uncaughtException');

    await vi.waitFor(() => expect(exit).toHaveBeenCalledExactlyOnceWith(1));
    expect(logger.error).toHaveBeenCalledWith('Uncaught exception:', error);
    expect(telemetry.captureError).toHaveBeenCalledExactlyOnceWith(error, { source: 'uncaughtException', fatal: true });
    expect(telemetry.shutdown).toHaveBeenCalledWith(50);
    expect(vi.mocked(telemetry.shutdown).mock.invocationCallOrder[0]).toBeLessThan(exit.mock.invocationCallOrder[0]);
  });

  it('names unhandled rejections, and removes its handler', async () => {
    const proc = new EventEmitter();
    const exit = vi.fn();
    const remove = installCrashReporting(fakeTelemetry(), { proc: proc as never, exit });
    proc.emit('uncaughtException', 'reason', 'unhandledRejection');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
    expect(logger.error).toHaveBeenCalledWith('Unhandled rejection:', 'reason');
    remove();
    expect(proc.listenerCount('uncaughtException')).toBe(0);
  });
});
