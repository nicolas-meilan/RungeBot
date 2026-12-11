import { useQuery } from '@tanstack/react-query';
import { useRouterState } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { panelTelemetrySchema, type Session } from '@runge-bot/contracts/session';
import { apiRequest } from '../api/apiClient';
import { getDesktopBridge } from '../desktop/desktopBridge';
import { PANEL_TELEMETRY_KEY } from '../session/session';
import {
  capturePanelError, startPanelTelemetry, stopPanelTelemetry, trackPanelEvent, type LoadPostHog,
} from './telemetryClient';

/** The panel's telemetry settings: whether it sends, and where. */
export const usePanelTelemetrySettings = () => useQuery({
  queryKey: PANEL_TELEMETRY_KEY,
  queryFn: () => apiRequest('/api/session/telemetry', panelTelemetrySchema),
  staleTime: Infinity,
  retry: false,
});

/**
 * Starts the panel's anonymous usage when the server allows it, and stops it when it no longer does: page views (the
 * route's pattern, never its names or IDs, with the panel's language) and the page's uncaught errors. The writes are
 * reported by the API client. Renders nothing.
 */
export const PanelTelemetry = ({ session, load }: { session: Session; load?: LoadPostHog }) => {
  const { i18n } = useTranslation();
  const settings = usePanelTelemetrySettings();
  /** The installation and account it started for: it sends while they are the current ones. */
  const [startedFor, setStartedFor] = useState<string>();
  const routeId = useRouterState({ select: (state) => state.matches.at(-1)?.routeId });
  // The names of the session's accounts and channels: taken out of any error.
  const names = useMemo(() => [
    session.user.login, session.user.username, ...session.channels.flatMap(({ name, bot }) => (bot ? [name, bot] : [name])),
  ], [session]);
  const namesRef = useRef(names);
  useEffect(() => { namesRef.current = names; }, [names]);

  const data = settings.data;
  const target = data?.enabled ? `${data.installationId}:${data.accountId}` : undefined;
  const active = !!target && startedFor === target;
  useEffect(() => {
    if (!data?.enabled) {
      stopPanelTelemetry();
      return undefined;
    }
    let current = true;
    const bridge = getDesktopBridge();
    const id = `${data.installationId}:${data.accountId}`;
    void startPanelTelemetry(data, { mode: bridge ? 'desktop' : 'web', version: bridge?.version }, () => namesRef.current, load)
      .then((started) => { if (current) setStartedFor(started ? id : undefined); });
    return () => { current = false; };
  }, [data, load]);

  // Leaving the panel (logout) stops it.
  useEffect(() => () => stopPanelTelemetry(), []);

  const language = i18n.resolvedLanguage;
  useEffect(() => {
    if (active && routeId) trackPanelEvent('page_viewed', { page: routeId, language });
  }, [active, routeId, language]);

  useEffect(() => {
    if (!active) return undefined;
    const onError = (event: ErrorEvent) => capturePanelError(event.error ?? event.message, { source: 'error' });
    const onRejection = (event: PromiseRejectionEvent) => capturePanelError(event.reason, { source: 'unhandledrejection' });
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [active]);

  return null;
};
