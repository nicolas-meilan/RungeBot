/**
 * Where the app's window may go: it shows only the panel and the guide (/docs), even from a link that asks for a new
 * tab. Any other web or mail link opens in the system browser or mail app; the rest is blocked. Twitch logins never
 * show a page of Twitch here: the panel logs in with a code that the person authorizes in their browser or phone
 * (POST /auth/twitch/device), so the server routes that send a browser to Twitch are blocked.
 */

/** Server routes that send the browser to Twitch to log in: the panel's, and the one of an account that runs a channel. */
const LOGIN_START_PATHS: readonly string[] = ['/auth/twitch/panel', '/auth/twitch/login'];

/** Schemes the system may open for the user. */
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Main window: stay, open it outside, or nothing. */
export type NavigationDecision = 'allow' | 'external' | 'block';

const parseUrl = (url: string): URL | undefined => {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
};

/** A link the system browser or mail app may open: http(s) or mailto. */
export const isExternalUrl = (url: string): boolean => {
  const parsed = parseUrl(url);
  return parsed !== undefined && EXTERNAL_PROTOCOLS.has(parsed.protocol);
};

/** Whether `url` belongs to the app's own server (`appOrigin`, e.g. http://localhost:6789). */
export const isAppUrl = (url: string, appOrigin: string): boolean => parseUrl(url)?.origin === appOrigin;

const outside = (parsed: URL): 'external' | 'block' => (EXTERNAL_PROTOCOLS.has(parsed.protocol) ? 'external' : 'block');

/** What to do when the main window's page tries to go to `url`. */
export const decideNavigation = (url: string, appOrigin: string): NavigationDecision => {
  const parsed = parseUrl(url);
  if (!parsed) return 'block';
  if (parsed.origin === appOrigin) return LOGIN_START_PATHS.includes(parsed.pathname) ? 'block' : 'allow';
  return outside(parsed);
};

/** Whether `url` is a page of the app's guide: /docs and anything under it. */
export const isDocsUrl = (url: string, appOrigin: string): boolean => {
  const parsed = parseUrl(url);
  return parsed?.origin === appOrigin && (parsed.pathname === '/docs' || parsed.pathname.startsWith('/docs/'));
};

/** What to do with a new window (`target="_blank"`, `window.open`): the guide stays in the app (main window), nothing else does. */
export const decideNewWindow = (url: string, appOrigin: string): 'docs' | 'external' | 'block' => {
  if (isDocsUrl(url, appOrigin)) return 'docs';
  return isExternalUrl(url) ? 'external' : 'block';
};
