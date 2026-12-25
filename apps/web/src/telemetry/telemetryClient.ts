import type { PostHog, PostHogConfig } from 'posthog-js';
import type { PanelTelemetry } from '@runge-bot/contracts/session';
import { redactExceptionProperties } from '@runge-bot/contracts/telemetryRedaction';
import { useSyncExternalStore } from 'react';

/**
 * The panel's anonymous usage (Plan H). Only when the server says so (GET /api/session/telemetry: the installation
 * sends, and this account accepted the terms and shares its statistics), posthog-js is loaded, with everything
 * automatic off: only the events below, chosen one by one, with no URL, no page title, no cookie, no storage.
 */

type Value = string | number | boolean;
export type PanelEventProperties = Readonly<Record<string, Value | undefined>>;

export type EnabledPanelTelemetry = Extract<PanelTelemetry, { enabled: true }>;

/** What the panel needs of posthog-js: a narrow part, so tests can pass a fake. */
export type PanelTelemetryClient = Pick<PostHog, 'capture' | 'captureException' | 'register'>;

export type LoadPostHog = () => Promise<{ default: PostHog }>;

/** Properties posthog-js adds that could carry the address (the overlay's has its token), the title, or the referrer. */
const LOCATION_PROPERTY = /url|href|pathname|host|referr|title|search|hash/i;

/** Every event: what is chosen here, never where the panel is open. Errors go through the redactor too. */
export const sanitizePanelEvent = <T extends { properties: Record<string, unknown>; $set?: unknown; $set_once?: unknown }>(
  event: T,
  knownValues: () => readonly string[],
): T => {
  const properties = Object.fromEntries(Object.entries(event.properties).filter(([name]) => !LOCATION_PROPERTY.test(name)));
  // No person properties: events are anonymous.
  const sanitized = { ...event, properties: redactExceptionProperties(properties, knownValues()) };
  delete sanitized.$set;
  delete sanitized.$set_once;
  return sanitized;
};

/** posthog-js with everything automatic off: no autocapture, replay, heatmaps, page views, flags, surveys, or storage. */
export const posthogConfig = (settings: EnabledPanelTelemetry, knownValues: () => readonly string[]): Partial<PostHogConfig> => ({
  api_host: settings.host,
  bootstrap: { distinctID: settings.installationId, isIdentifiedID: false },
  person_profiles: 'never',
  persistence: 'memory',
  disable_persistence: true,
  autocapture: false,
  capture_pageview: false,
  capture_pageleave: false,
  rageclick: false,
  capture_dead_clicks: false,
  capture_heatmaps: false,
  enable_heatmaps: false,
  capture_performance: false,
  capture_exceptions: false,
  disable_session_recording: true,
  disable_surveys: true,
  disable_product_tours: true,
  disable_conversations: true,
  disable_web_experiments: true,
  disable_external_dependency_loading: true,
  advanced_disable_flags: true,
  advanced_disable_feature_flags: true,
  // The desktop app's user agent says RungeBot/<version>, and posthog-js drops every event of a "bot/".
  opt_out_useragent_filter: true,
  save_referrer: false,
  property_denylist: ['$current_url', '$pathname', '$host', '$referrer', '$referring_domain', 'title', '$browser_type'],
  before_send: (event) => (event ? sanitizePanelEvent(event, knownValues) : event),
});

let client: PanelTelemetryClient | undefined;
const listeners = new Set<() => void>();
const setClient = (next: PanelTelemetryClient | undefined) => {
  if (client === next) return;
  client = next;
  for (const listener of listeners) listener();
};
let started: string | undefined;
/** The current account's names: posthog-js keeps its first configuration when another account starts it again. */
let currentNames: () => readonly string[] = () => [];

/** Whether events go out right now. */
export const isPanelTelemetryActive = (): boolean => !!client;

/**
 * Loads posthog-js and starts sending, once per account and installation; resolves with whether it sends. `knownValues` are the account's names, taken
 * out of any error. Never throws: a blocker that stops the script just leaves the panel without statistics.
 */
export const startPanelTelemetry = async (
  settings: EnabledPanelTelemetry,
  base: PanelEventProperties,
  knownValues: () => readonly string[],
  load: LoadPostHog = () => import('posthog-js'),
): Promise<boolean> => {
  const id = `${settings.installationId}:${settings.accountId}`;
  if (started === id) return isPanelTelemetryActive();
  stopPanelTelemetry();
  started = id;
  try {
    const { default: posthog } = await load();
    if (started !== id) return false;
    currentNames = knownValues;
    posthog.init(settings.key, posthogConfig(settings, () => currentNames()));
    // Versions up to 0.3.7 stopped with an opt-out, which posthog-js stores for good: the server decides who sends.
    // Opting in starts the queue that init left paused; then nothing stays stored.
    if (posthog.has_opted_out_capturing()) {
      posthog.opt_in_capturing({ captureEventName: false });
      posthog.clear_opt_in_out_capturing();
    }
    posthog.register({ ...clean(base), channel_id: settings.accountId, platform: 'twitch', mode: base.mode ?? 'web', $process_person_profile: false });
    setClient(posthog);
    return true;
  } catch {
    if (started === id) started = undefined;
    return false;
  }
};

/** Stops sending (statistics turned off, logged out). Nothing is captured without `client`, so no opt-out is stored. */
export const stopPanelTelemetry = (): void => {
  started = undefined;
  setClient(undefined);
};

/**
 * Whether the panel sends now, as React state: for an event of something that shows at once (a first-run prompt),
 * which would otherwise be lost while posthog-js loads.
 */
export const usePanelTelemetryActive = (): boolean => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  isPanelTelemetryActive,
  () => false,
);

const clean = (properties: PanelEventProperties): Record<string, Value> => (
  Object.fromEntries(Object.entries(properties).filter((entry): entry is [string, Value] => entry[1] !== undefined))
);

/** Sends a usage event of the panel. Never throws. */
export const trackPanelEvent = (event: string, properties: PanelEventProperties = {}): void => {
  try {
    client?.capture(event, clean(properties));
  } catch {
    // Telemetry never breaks the panel.
  }
};

/** Sends an error of the panel (redacted before it leaves). Never throws. */
export const capturePanelError = (error: unknown, properties: PanelEventProperties = {}): void => {
  try {
    client?.captureException(error, clean(properties));
  } catch {
    // Telemetry never breaks the panel.
  }
};

/** The words of the API's paths that say what was done; anything else (names, aliases, IDs) goes as `:id`. */
const ACTION_WORDS = new Set([
  'commands', 'defaults', 'reactions', 'events', 'eventsub', 'powerup', 'timers', 'lists', 'items', 'clean', 'availability', 'variables',
  'settings', 'overlay', 'triggers', 'remove', 'assets', 'token', 'status', 'pause', 'resume', 'messages', 'import', 'export', 'music', 'player', 'queue', 'promote', 'playlist', 'shortcuts', 'providers', 'key', 'giveaways', 'current', 'people', 'test',
  'ai-helper', 'confirmations',
]);

/**
 * What a write of the panel did, without its names: `POST commands`, `DELETE overlay/assets/:id`, `PUT lists/:id/items`.
 * Undefined for what is not a channel's API (the session, the login).
 */
export const describeApiAction = (method: string, path: string): { action: string; method: string } | undefined => {
  const match = /^\/api\/channels\/[^/]+\/([^?#]*)/.exec(path);
  if (!match) return undefined;
  const parts = match[1].split('/').filter(Boolean).map((part) => {
    const word = decodeURIComponent(part);
    return ACTION_WORDS.has(word) ? word : ':id';
  });
  if (!parts.length) return undefined;
  return { action: parts.join('/'), method: method.toUpperCase() };
};

/** Reports a channel write that succeeded (or an export), from the API client. */
export const trackApiAction = (method: string, path: string): void => {
  if (!client) return;
  const described = describeApiAction(method, path);
  if (described) trackPanelEvent('panel_action', described);
};
