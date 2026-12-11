/**
 * Anonymous usage statistics and errors. The core only knows this port: the server and the panel plug in
 * their adapters, and without telemetry configured (or before any account accepts the terms) it is a no-op.
 * Properties are flat and chosen one by one: never Twitch names or IDs, chat text, templates, variables,
 * tokens, URLs, or file paths.
 */
export type TelemetryValue = string | number | boolean;
export type TelemetryProperties = Readonly<Record<string, TelemetryValue | undefined>>;

export interface Telemetry {
  /** Records a usage event. Never throws and never waits for the network. */
  track: (event: string, properties?: TelemetryProperties) => void;
  /** Records an error after redacting its message and stack. Never throws and never waits for the network. */
  captureError: (error: unknown, context?: TelemetryProperties) => void;
}

/** Telemetry that sends nothing: development, tests, TELEMETRY=off, and installations whose accounts did not accept. */
export const noopTelemetry: Telemetry = Object.freeze({
  track: () => undefined,
  captureError: () => undefined,
});
