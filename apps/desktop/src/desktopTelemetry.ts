import fs from 'node:fs';
import path from 'node:path';
import { PostHog, type PostHogOptions } from 'posthog-node';
import { telemetryStatusSchema, type TelemetryStatus } from '@runge-bot/contracts/serverProcess';
import { createErrorDeduper } from '@runge-bot/contracts/telemetry';
import { redactExceptionProperties } from '@runge-bot/contracts/telemetryRedaction';

/** What the main process remembers of the server's telemetry, to report its own errors on the next starts too. */
export const TELEMETRY_STATE_FILE = 'telemetry.json';

export type TelemetryValue = string | number | boolean;
export type TelemetryProperties = Readonly<Record<string, TelemetryValue | undefined>>;

export interface DesktopTelemetryOptions {
  /** The project's key written into the bundle; empty sends nothing. */
  key: string;
  host: string;
  /** Electron's userData: where the last status the server gave is kept. */
  dir: string;
  /** Sent with every event and error: version, process, system, distribution. */
  baseProperties: TelemetryProperties;
  /** Names to redact wherever they appear (the logins of the running channels). */
  knownValues: () => readonly string[];
  /** For tests: where requests go instead of the network, and the clock of the error deduplication. */
  fetch?: PostHogOptions['fetch'];
  now?: () => number;
}

export interface DesktopTelemetry {
  /** Takes the status the server gave when it got ready (whether an account accepted, and the installation's ID). */
  update: (status: TelemetryStatus | undefined) => void;
  track: (event: string, properties?: TelemetryProperties) => void;
  /** Sends an error, redacted, once an hour at most. Never throws. */
  captureError: (error: unknown, context?: TelemetryProperties) => void;
  /** Sends what is queued, waiting at most `timeoutMs`. Never rejects. */
  shutdown: (timeoutMs: number) => Promise<void>;
}

interface StoredState {
  installationId: string;
  active: boolean;
}

const readState = (dir: string): StoredState | undefined => {
  try {
    const parsed = telemetryStatusSchema.safeParse(JSON.parse(fs.readFileSync(path.join(dir, TELEMETRY_STATE_FILE), 'utf8')));
    return parsed.success && parsed.data.installationId ? { installationId: parsed.data.installationId, active: parsed.data.active } : undefined;
  } catch {
    return undefined;
  }
};

const writeState = (dir: string, state: StoredState | undefined): void => {
  const file = path.join(dir, TELEMETRY_STATE_FILE);
  try {
    if (!state) {
      fs.rmSync(file, { force: true });
      return;
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
    fs.renameSync(`${file}.tmp`, file);
  } catch {
    // Without the file, the next start waits for the server again.
  }
};

const cleanProperties = (properties: TelemetryProperties = {}): Record<string, TelemetryValue> => (
  Object.fromEntries(Object.entries(properties).filter((entry): entry is [string, TelemetryValue] => entry[1] !== undefined))
);

/**
 * The telemetry of the desktop app's main process. It has no database: it sends only while the last status the
 * server gave says an account accepted the terms (kept in userData, so an error before the server is ready on a
 * later start is reported too), under the installation's ID. Without a key it never creates the PostHog client.
 * Same rules as the server's: anonymous, no GeoIP, no automatic capture, errors redacted and once an hour.
 */
export const createDesktopTelemetry = (options: DesktopTelemetryOptions): DesktopTelemetry => {
  let state = options.key ? readState(options.dir) : undefined;
  let client: PostHog | undefined;
  let stopped = false;
  const errors = createErrorDeduper(options.now);

  const target = (): { client: PostHog; installationId: string } | undefined => {
    if (stopped || !options.key || !state?.active) return undefined;
    if (!client) {
      client = new PostHog(options.key, {
        host: options.host,
        disableGeoip: true,
        enableExceptionAutocapture: false,
        flushAt: 20,
        flushInterval: 30_000,
        fetch: options.fetch,
        beforeSend: (event) => ({
          ...event,
          properties: event.properties ? redactExceptionProperties(event.properties, options.knownValues()) : event.properties,
        }),
      });
      client.on('error', () => undefined);
    }
    return { client, installationId: state.installationId };
  };

  const properties = (extra?: TelemetryProperties) => ({
    ...cleanProperties(options.baseProperties),
    ...cleanProperties(extra),
    $process_person_profile: false,
  });

  const safely = (send: () => void) => {
    try {
      send();
    } catch {
      // Telemetry never breaks the app.
    }
  };

  return {
    update: (status) => {
      if (!options.key) return;
      state = status?.installationId ? { installationId: status.installationId, active: status.active } : undefined;
      writeState(options.dir, state);
    },
    track: (event, extra) => safely(() => {
      const current = target();
      current?.client.capture({ distinctId: current.installationId, event, properties: properties(extra) });
    }),
    captureError: (error, context) => safely(() => {
      const current = target();
      if (!current || !errors.shouldSend(error)) return;
      current.client.captureException(error, { distinctId: current.installationId, properties: properties(context) });
    }),
    shutdown: async (timeoutMs) => {
      stopped = true;
      await client?.shutdown(timeoutMs).catch(() => undefined);
    },
  };
};
