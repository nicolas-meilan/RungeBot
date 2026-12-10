/**
 * Where the app's window may go. The panel and the Twitch login stay inside it (the session cookie lives in the
 * window); any other web or mail link opens in the system browser or mail app; everything else is blocked.
 */

/** Sites the Twitch login goes through, which open inside the window (auth.twitch.tv: switching accounts). */
export const TWITCH_LOGIN_ORIGINS: readonly string[] = ['https://id.twitch.tv', 'https://auth.twitch.tv', 'https://www.twitch.tv'];

/** Schemes the system may open for the user. */
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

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

/** What to do when the window's page tries to go to `url`: stay in the window, open it outside, or nothing. */
export const decideNavigation = (url: string, appOrigin: string): NavigationDecision => {
  const parsed = parseUrl(url);
  if (!parsed) return 'block';
  if (parsed.origin === appOrigin || TWITCH_LOGIN_ORIGINS.includes(parsed.origin)) return 'allow';
  return EXTERNAL_PROTOCOLS.has(parsed.protocol) ? 'external' : 'block';
};

/** What to do with a new window (`target="_blank"`, `window.open`): never one inside the app. */
export const decideNewWindow = (url: string): Exclude<NavigationDecision, 'allow'> => (
  isExternalUrl(url) ? 'external' : 'block'
);
