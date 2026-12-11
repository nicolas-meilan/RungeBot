/**
 * What every telemetry client (the server, the desktop app's main process, and the panel) shares, besides the
 * redaction in telemetryRedaction.ts.
 */

/** Where events go by default: PostHog's EU region. */
export const DEFAULT_TELEMETRY_HOST = 'https://eu.i.posthog.com';

/** How often the same error is sent at most: once an hour per installation. */
export const ERROR_REPEAT_MS = 60 * 60 * 1000;
/** Fingerprints remembered at most: past this the oldest is forgotten (a new error is never dropped for room). */
const MAX_FINGERPRINTS = 500;

/** The same error twice: its type, its message, and the first line of its stack that is not the message. */
export const errorFingerprint = (error: unknown): string => {
  if (!(error instanceof Error)) return `${typeof error}:${typeof error === 'string' ? error : ''}`;
  const frame = error.stack?.split('\n').map((line) => line.trim()).find((line) => line.startsWith('at ')) ?? '';
  return `${error.name}:${error.message}:${frame}`;
};

/**
 * Lets each error through once per `repeatMs`: `shouldSend` answers true the first time it sees a fingerprint and
 * again once that time passed.
 */
export const createErrorDeduper = (now: () => number = Date.now, repeatMs: number = ERROR_REPEAT_MS) => {
  const lastSent = new Map<string, number>();
  return {
    shouldSend: (error: unknown): boolean => {
      const fingerprint = errorFingerprint(error);
      const time = now();
      const previous = lastSent.get(fingerprint);
      if (previous !== undefined && time - previous < repeatMs) return false;
      lastSent.delete(fingerprint);
      lastSent.set(fingerprint, time);
      if (lastSent.size > MAX_FINGERPRINTS) lastSent.delete(lastSent.keys().next().value as string);
      return true;
    },
  };
};
