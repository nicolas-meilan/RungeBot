/**
 * Where the app's windows may go. The main window shows only the panel; every Twitch login opens in a login window
 * over it (closing that window is how the user goes back), which comes back to the main window once Twitch sends the
 * browser to the app again. The guide (/docs) opens in a window of its own, like the new tab of the web version. Any
 * other web or mail link opens in the system browser or mail app; the rest is blocked.
 */

/** Sites the Twitch login goes through (auth.twitch.tv: switching accounts). */
export const TWITCH_LOGIN_ORIGINS: readonly string[] = ['https://id.twitch.tv', 'https://auth.twitch.tv', 'https://www.twitch.tv'];

/** Server routes that start a login: the panel's, and the one of an account that runs a channel. */
const LOGIN_START_PATHS: readonly string[] = ['/auth/twitch/panel', '/auth/twitch/login'];

/** Schemes the system may open for the user. */
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Main window: stay, open the login window with the URL, open it outside, or nothing. */
export type NavigationDecision = 'allow' | 'login' | 'external' | 'block';

/** Login window: stay (Twitch), give the URL back to the main window and close (the app), open it outside, or nothing. */
export type LoginNavigationDecision = 'allow' | 'finish' | 'external' | 'block';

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
  if (parsed.origin === appOrigin) return LOGIN_START_PATHS.includes(parsed.pathname) ? 'login' : 'allow';
  if (TWITCH_LOGIN_ORIGINS.includes(parsed.origin)) return 'login';
  return outside(parsed);
};

/** What to do when the login window's page tries to go to `url`. */
export const decideLoginNavigation = (url: string, appOrigin: string): LoginNavigationDecision => {
  const parsed = parseUrl(url);
  if (!parsed) return 'block';
  if (parsed.origin === appOrigin) return 'finish';
  if (TWITCH_LOGIN_ORIGINS.includes(parsed.origin)) return 'allow';
  return outside(parsed);
};

/** Whether `url` is a page of the app's guide: /docs and anything under it. */
export const isDocsUrl = (url: string, appOrigin: string): boolean => {
  const parsed = parseUrl(url);
  return parsed?.origin === appOrigin && (parsed.pathname === '/docs' || parsed.pathname.startsWith('/docs/'));
};

/** Guide window: stay (the guide), open it outside, or nothing (the panel stays in the main window). */
export type DocsNavigationDecision = 'allow' | 'external' | 'block';

/** What to do when the guide window's page tries to go to `url`. */
export const decideDocsNavigation = (url: string, appOrigin: string): DocsNavigationDecision => {
  if (isDocsUrl(url, appOrigin)) return 'allow';
  const parsed = parseUrl(url);
  if (!parsed || parsed.origin === appOrigin) return 'block';
  return outside(parsed);
};

/** What to do with a new window (`target="_blank"`, `window.open`): the guide opens in its window, nothing else inside the app. */
export const decideNewWindow = (url: string, appOrigin: string): 'docs' | 'external' | 'block' => {
  if (isDocsUrl(url, appOrigin)) return 'docs';
  return isExternalUrl(url) ? 'external' : 'block';
};
