import { readFile } from 'fs/promises';
import { getAppConfig } from '@twitch-bot/config/appConfig';
import { getAssetPath } from '@twitch-bot/config/paths';

/** A Host header that is only a hostname (or bracketed IPv6) and an optional port. */
const VALID_HOST = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

/**
 * URL of the events WebSocket for one overlay token: under BOT_EVENTS_URL when it is set, otherwise
 * on the host the page was requested from (the same server and port), or localhost.
 */
export const getOverlayEventsUrl = (overlayToken: string, requestHost: string | undefined): string => {
  const { overlay, server } = getAppConfig();
  const host = requestHost && VALID_HOST.test(requestHost) ? requestHost : `localhost:${server.port}`;
  const base = overlay.botEventsUrl || `ws://${host}`;
  return `${base.replace(/\/+$/, '')}/events/${overlayToken}`;
};

/** URL of the overlay page of a token, on the host the panel was requested from (or localhost). */
export const getOverlayPageUrlFor = (overlayToken: string, requestHost: string | undefined): string => {
  const host = requestHost && VALID_HOST.test(requestHost) ? requestHost : `localhost:${getAppConfig().server.port}`;
  return `http://${host}/overlay/${overlayToken}`;
};

/** The overlay page of one token, with its events URL and the obs-websocket password (until D1). */
export const renderOverlayPage = async (overlayToken: string, requestHost: string | undefined): Promise<string> => {
  const html = await readFile(getAssetPath('obsViews', 'botEventsHandler.html'), 'utf8');
  return html
    .replace('__WEBSOCKET_URL__', () => getOverlayEventsUrl(overlayToken, requestHost))
    .replace('__PASSWORD__', () => getAppConfig().overlay.botEventsPassword);
};
