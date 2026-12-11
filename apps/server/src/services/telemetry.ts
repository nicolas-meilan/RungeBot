import type { AppConfig } from '@runge-bot/config/appConfig';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { noopTelemetry, type Telemetry } from '@runge-bot/core/domain/telemetry';

/** What an adapter (PostHog) needs: where to send, the project's key, who this installation is, and what to redact. */
export interface TelemetryAdapterSettings {
  key: string;
  host: string;
  installationId: string;
  /** The names of this installation's accounts, read again with the consent: redacted wherever they appear. */
  knownValues: () => readonly string[];
}

/** An adapter: sends events and errors, and sends what it holds before the process ends. */
export interface TelemetryAdapter extends Telemetry {
  /** Sends what is queued and stops, waiting at most `timeoutMs`. Never rejects. */
  shutdown: (timeoutMs: number) => Promise<void>;
}

export type TelemetryAdapterFactory = (settings: TelemetryAdapterSettings) => TelemetryAdapter;

/** The process' telemetry: sends only while allowed, and is told when consent may have changed. */
export interface ServerTelemetry extends Telemetry {
  /**
   * Re-reads whether any account accepted the terms (and the account names to redact); the adapter is created on the
   * first acceptance. Until the first call nothing is sent. Never throws: a failed read counts as not allowed.
   */
  refreshConsent: () => Promise<boolean>;
  /** Whether events are sent right now. */
  isActive: () => boolean;
  /** The installation's random ID, once read by refreshConsent (also while not allowed). */
  installationId: () => string | undefined;
  /** Sends what is queued, waiting at most `timeoutMs`, and stops sending. Never rejects. */
  shutdown: (timeoutMs: number) => Promise<void>;
}

/** Telemetry that never sends: TELEMETRY=off, no TELEMETRY_KEY, or before the database is open. */
export const inactiveTelemetry: ServerTelemetry = Object.freeze({
  ...noopTelemetry,
  refreshConsent: async () => false,
  isActive: () => false,
  installationId: () => undefined,
  shutdown: async () => undefined,
});

/** Whether the deploy configuration lets telemetry send at all (it still waits for an account's acceptance). */
export const isTelemetryConfigured = (config: AppConfig['telemetry']): boolean => config.enabled && !!config.key;

/**
 * The telemetry of a server process. Without TELEMETRY=on and a TELEMETRY_KEY it never creates the adapter;
 * with them, it sends only after some account accepted the terms. Calls never throw and never wait.
 */
export const createServerTelemetry = (
  config: AppConfig['telemetry'],
  repos: Pick<Repositories, 'telemetry'>,
  createAdapter: TelemetryAdapterFactory,
): ServerTelemetry => {
  if (!isTelemetryConfigured(config)) return inactiveTelemetry;

  let adapter: TelemetryAdapter | undefined;
  let allowed = false;
  let stopped = false;
  let installationId: string | undefined;
  let knownValues: readonly string[] = [];

  const refreshConsent = async (): Promise<boolean> => {
    if (stopped) return false;
    try {
      installationId ??= await repos.telemetry.getInstallationId();
      knownValues = await repos.telemetry.getAccountNames();
      allowed = await repos.telemetry.hasAcceptedTerms();
      if (allowed && !adapter) {
        adapter = createAdapter({ key: config.key, host: config.host, installationId, knownValues: () => knownValues });
      }
    } catch {
      allowed = false;
    }
    return allowed && !!adapter;
  };

  const whenAllowed = (send: (target: Telemetry) => void): void => {
    if (stopped || !allowed || !adapter) return;
    try {
      send(adapter);
    } catch {
      // Telemetry never breaks the bot.
    }
  };

  return {
    track: (event, properties) => whenAllowed((target) => target.track(event, properties)),
    captureError: (error, context) => whenAllowed((target) => target.captureError(error, context)),
    refreshConsent,
    isActive: () => !stopped && allowed && !!adapter,
    installationId: () => installationId,
    shutdown: async (timeoutMs) => {
      stopped = true;
      await adapter?.shutdown(timeoutMs).catch(() => undefined);
    },
  };
};
