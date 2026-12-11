import logger from '@runge-bot/core/utils/logger';
import type { ServerTelemetry } from './telemetry';

/** How long a crash waits for its error to be sent before the process exits. */
export const CRASH_FLUSH_TIMEOUT_MS = 2_000;

export interface CrashReportingOptions {
  proc?: Pick<typeof process, 'on' | 'off'>;
  exit?: (code: number) => void;
  flushTimeoutMs?: number;
}

/**
 * Reports uncaught exceptions and unhandled rejections, then ends the process with code 1 as Node does without a
 * handler (after logging the error). Installed only when telemetry is configured: otherwise Node's own behavior stays.
 * Returns the function that removes the handler.
 */
export const installCrashReporting = (
  telemetry: ServerTelemetry,
  { proc = process, exit = (code) => process.exit(code), flushTimeoutMs = CRASH_FLUSH_TIMEOUT_MS }: CrashReportingOptions = {},
): (() => void) => {
  let crashing = false;
  // With no unhandledRejection listener, Node raises unhandled rejections here too, with that origin.
  const onCrash = (error: unknown, origin: string) => {
    if (crashing) return;
    crashing = true;
    logger.error(origin === 'unhandledRejection' ? 'Unhandled rejection:' : 'Uncaught exception:', error);
    telemetry.captureError(error, { source: origin, fatal: true });
    void telemetry.shutdown(flushTimeoutMs).finally(() => exit(1));
  };
  proc.on('uncaughtException', onCrash);
  return () => { proc.off('uncaughtException', onCrash); };
};
