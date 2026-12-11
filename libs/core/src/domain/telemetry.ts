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

/** The platforms a channel can be on. Every channel event carries it, with the channel's random ID. */
export type TelemetryPlatform = 'twitch';

/** What a channel has configured, for its daily heartbeat: counts and flags only, never names or texts. */
export interface ChannelUsage {
  /** The account's database ID: only to match counters, never sent. */
  userId: number;
  /** The account's random telemetry ID (`user.telemetry_id`): what is sent as the channel. */
  telemetryId: string;
  platform: TelemetryPlatform;
  /** The account's switch: false after it turned statistics off (its channel sends no heartbeat). */
  shareStats: boolean;
  /** A bot is assigned and both accounts have their tokens. */
  ready: boolean;
  pause: 'manual' | 'inactive' | null;
  /** The broadcaster's own account is the bot. */
  ownBot: boolean;
  /** The bot serves other channels too. */
  sharedBot: boolean;
  /** The channel set an AI endpoint. */
  ai: boolean;
  commands: number;
  events: number;
  timers: number;
  lists: number;
  variables: number;
  overlayTriggers: number;
  overlayElements: number;
  overlayFiles: number;
}

/** A counter of a channel since the last heartbeat (commands run, overlay alerts...). */
export interface UsageCount {
  userId: number;
  name: string;
  count: number;
}

/** What an account decided about the terms and its statistics, and its random ID in telemetry. */
export interface AccountConsent {
  /** The version (date) of the terms it accepted, or null until it accepts them. */
  termsAcceptedVersion: string | null;
  /** Whether it shares its channel's anonymous statistics and its panel's usage. */
  shareStats: boolean;
  telemetryId: string;
}
