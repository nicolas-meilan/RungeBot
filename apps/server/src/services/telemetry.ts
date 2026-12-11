import type { AppConfig } from '@runge-bot/config/appConfig';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { noopTelemetry, type Telemetry } from '@runge-bot/core/domain/telemetry';

/** What an adapter (PostHog) needs: where to send, the project's key, and who this installation is. */
export interface TelemetryAdapterSettings {
  key: string;
  host: string;
  installationId: string;
}

export type TelemetryAdapterFactory = (settings: TelemetryAdapterSettings) => Telemetry;

/** The process' telemetry: sends only while allowed, and is told when consent may have changed. */
export interface ServerTelemetry extends Telemetry {
  /**
   * Re-reads whether any account accepted the terms; the adapter is created on the first acceptance. Until the
   * first call nothing is sent. Never throws: a failed read counts as not allowed.
   */
  refreshConsent: () => Promise<boolean>;
  /** Whether events are sent right now. */
  isActive: () => boolean;
}

const inactive: ServerTelemetry = Object.freeze({
  ...noopTelemetry,
  refreshConsent: async () => false,
  isActive: () => false,
});

/**
 * The telemetry of a server process. Without TELEMETRY=on and a TELEMETRY_KEY it never creates the adapter;
 * with them, it sends only after some account accepted the terms. Calls never throw and never wait.
 */
export const createServerTelemetry = (
  config: AppConfig['telemetry'],
  repos: Pick<Repositories, 'telemetry'>,
  createAdapter: TelemetryAdapterFactory,
): ServerTelemetry => {
  if (!config.enabled || !config.key) return inactive;

  let adapter: Telemetry | undefined;
  let allowed = false;

  const refreshConsent = async (): Promise<boolean> => {
    try {
      allowed = await repos.telemetry.hasAcceptedTerms();
      if (allowed && !adapter) {
        adapter = createAdapter({ key: config.key, host: config.host, installationId: await repos.telemetry.getInstallationId() });
      }
    } catch {
      allowed = false;
    }
    return allowed && !!adapter;
  };

  const whenAllowed = (send: (target: Telemetry) => void): void => {
    if (!allowed || !adapter) return;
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
    isActive: () => allowed && !!adapter,
  };
};
