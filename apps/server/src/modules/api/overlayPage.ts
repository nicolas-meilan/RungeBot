import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { getAssetPath, getOverlayAppDir } from '@runge-bot/config/paths';
import path from 'path';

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

/** The overlay page of one token, with its WebSocket and public config endpoint. */
export const renderOverlayPage = async (overlayToken: string, requestHost: string | undefined): Promise<string> => {
  const overlayIndex = path.join(getOverlayAppDir(), 'index.html');
  if (existsSync(overlayIndex)) {
    const html = await readFile(overlayIndex, 'utf8');
    const runtime = JSON.stringify({
      eventsUrl: getOverlayEventsUrl(overlayToken, requestHost),
      configUrl: `/overlay/${overlayToken}/config`,
    }).replace(/</g, '\\u003c');
    return html.replace('</head>', `<script>window.RUNGE_OVERLAY=${runtime};</script></head>`);
  }
  const html = await readFile(getAssetPath('obsViews', 'botEventsHandler.html'), 'utf8');
  return html
    .replace('__WEBSOCKET_URL__', () => getOverlayEventsUrl(overlayToken, requestHost))
    .replace('__PASSWORD__', () => getAppConfig().overlay.botEventsPassword);
};
