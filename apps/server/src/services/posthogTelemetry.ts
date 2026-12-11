import { PostHog, type PostHogOptions } from 'posthog-node';
import { createErrorDeduper } from '@runge-bot/contracts/telemetry';
import { redactExceptionProperties } from '@runge-bot/contracts/telemetryRedaction';
import type { TelemetryProperties } from '@runge-bot/core/domain/telemetry';
import type { TelemetryAdapter, TelemetryAdapterSettings } from './telemetry';

export interface PostHogTelemetryOptions {
  /** Sent with every event and error: version, mode, system. */
  baseProperties: TelemetryProperties;
  /** For tests: where requests go instead of the network. */
  fetch?: PostHogOptions['fetch'];
  /** For tests: the clock of the error deduplication. */
  now?: () => number;
}

const cleanProperties = (properties: TelemetryProperties): Record<string, string | number | boolean> => (
  Object.fromEntries(Object.entries(properties).filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined))
);

/**
 * The PostHog adapter of a Node process: anonymous events (the installation's ID, without a person profile), no
 * GeoIP, no automatic capture. Errors are sent once an hour at most, and their messages, frames, and source lines are
 * redacted after the SDK maps the frames to the uploaded source maps (chunk IDs come from the real file paths).
 */
export const createPostHogTelemetry = (settings: TelemetryAdapterSettings, options: PostHogTelemetryOptions): TelemetryAdapter => {
  const client = new PostHog(settings.key, {
    host: settings.host,
    disableGeoip: true,
    enableExceptionAutocapture: false,
    flushAt: 20,
    flushInterval: 30_000,
    fetch: options.fetch,
    beforeSend: (event) => ({
      ...event,
      properties: event.properties ? redactExceptionProperties(event.properties, settings.knownValues()) : event.properties,
    }),
  });
  // A failed send is not the bot's problem: the SDK reports it here instead of throwing.
  client.on('error', () => undefined);
  const errors = createErrorDeduper(options.now);
  const properties = (extra?: TelemetryProperties) => ({
    ...cleanProperties(options.baseProperties),
    ...cleanProperties(extra ?? {}),
    $process_person_profile: false,
  });

  return {
    track: (event, extra) => client.capture({ distinctId: settings.installationId, event, properties: properties(extra) }),
    captureError: (error, context) => {
      if (!errors.shouldSend(error)) return;
      client.captureException(error, { distinctId: settings.installationId, properties: properties(context) });
    },
    shutdown: (timeoutMs) => client.shutdown(timeoutMs).catch(() => undefined),
  };
};
