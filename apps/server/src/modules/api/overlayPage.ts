import { readFile } from 'fs/promises';
import path from 'path';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { getPublicOrigin } from '@runge-bot/config/publicServer';
import { getOverlayAppDir } from '@runge-bot/config/paths';

/** A Host header that is only a hostname (or bracketed IPv6) and an optional port. */
const VALID_HOST = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

/**
 * URL of the events WebSocket for one overlay token: under BOT_EVENTS_URL when it is set, then on a published server's
 * address (wss with HTTPS), otherwise on the host the page was requested from (the same server and port), or localhost.
 */
export const getOverlayEventsUrl = (overlayToken: string, requestHost: string | undefined): string => {
  const { overlay, server } = getAppConfig();
  const host = requestHost && VALID_HOST.test(requestHost) ? requestHost : `localhost:${server.port}`;
  const base = overlay.botEventsUrl || getPublicOrigin()?.replace(/^http/, 'ws') || `ws://${host}`;
  return `${base.replace(/\/+$/, '')}/events/${overlayToken}`;
};

/**
 * YouTube's player refuses most music videos on a page of 127.0.0.1, and plays them on localhost, the same computer:
 * the overlay always goes by the second name.
 */
const withoutLoopbackIp = (host: string): string => host.replace(/^127\.0\.0\.1(?=:|$)/, 'localhost');

/** Where the overlay page of a source that has 127.0.0.1 in its address moves to; undefined when it is fine as it is. */
export const getOverlayRedirect = (requestHost: string | undefined, path: string): string | undefined => {
  if (!requestHost || !VALID_HOST.test(requestHost)) return undefined;
  const host = withoutLoopbackIp(requestHost);
  return host === requestHost ? undefined : `http://${host}${path}`;
};

/** URL of the overlay page of a token: on a published server's address, or on the host the panel was requested from (or localhost). */
export const getOverlayPageUrlFor = (overlayToken: string, requestHost: string | undefined): string => {
  const host = requestHost && VALID_HOST.test(requestHost) ? requestHost : `localhost:${getAppConfig().server.port}`;
  return `${getPublicOrigin() ?? `http://${withoutLoopbackIp(host)}`}/overlay/${overlayToken}`;
};

/**
 * The overlay page of one token: the built overlay app (`yarn build:overlay`) with what it needs to
 * start: its token, the events WebSocket, its config URL, and where it reports its errors.
 */
export const renderOverlayPage = async (overlayToken: string, requestHost: string | undefined): Promise<string> => {
  const html = await readFile(path.join(getOverlayAppDir(), 'index.html'), 'utf8');
  const runtime = JSON.stringify({
    token: overlayToken,
    eventsUrl: getOverlayEventsUrl(overlayToken, requestHost),
    configUrl: `/overlay/${overlayToken}/config`,
    errorsUrl: `/overlay/${overlayToken}/errors`,
  }).replace(/</g, '\\u003c');
  return html.replace('</head>', () => `<script>window.RUNGE_OVERLAY=${runtime};</script></head>`);
};
