import { TWITCH_LOGIN_ORIGINS } from './navigation';

/**
 * The Twitch session the window keeps after a login. The panel login reuses it (log out and in again quickly), but
 * the bot is another account: before its login the session is forgotten, so Twitch asks for that account from scratch
 * instead of offering the one that is signed in. The panel's own session (a localhost cookie) is not touched then.
 * A logout of the panel forgets everything the logins left: every cookie and the Twitch pages' storage.
 */

/** Path of the server route that starts the login of an account that runs a channel. */
const ACCOUNT_LOGIN_PATH = '/auth/twitch/login';

/** Path of the panel's logout (204 when the session ended). */
const LOGOUT_PATH = '/api/session/logout';

/** Storage the Twitch login pages may keep besides cookies. */
const TWITCH_STORAGES = ['localstorage', 'indexdb', 'serviceworkers', 'cachestorage'] as const;

interface StoredCookie {
  name: string;
  domain?: string;
  path?: string;
  secure?: boolean;
}

/** The part of Electron's Session this module uses. */
export interface BrowserSession {
  cookies: {
    get(filter: { domain?: string }): Promise<StoredCookie[]>;
    remove(url: string, name: string): Promise<void>;
  };
  clearStorageData(options: { origin: string; storages: (typeof TWITCH_STORAGES)[number][] }): Promise<void>;
}

const isTwitchDomain = (domain: string) => {
  const host = domain.replace(/^\./, '').toLowerCase();
  return host === 'twitch.tv' || host.endsWith('.twitch.tv');
};

/** Whether `url` starts the login of a channel's bot (the panel's link to the server's account login). */
export const isBotLoginUrl = (url: string, appOrigin: string): boolean => {
  try {
    const parsed = new URL(url);
    return parsed.origin === appOrigin && parsed.pathname === ACCOUNT_LOGIN_PATH && parsed.searchParams.get('role') === 'bot';
  } catch {
    return false;
  }
};

/** Whether a finished request is a successful logout of the panel. */
export const isLogoutRequest = (
  request: { method: string; url: string; statusCode: number },
  appOrigin: string,
): boolean => {
  try {
    const parsed = new URL(request.url);
    return request.method === 'POST' && request.statusCode === 204 && parsed.origin === appOrigin && parsed.pathname === LOGOUT_PATH;
  } catch {
    return false;
  }
};

const removeCookies = (session: BrowserSession, cookies: StoredCookie[]) => Promise.all(cookies
  .filter((cookie) => cookie.domain !== undefined)
  .map((cookie) => {
    const host = (cookie.domain as string).replace(/^\./, '');
    return session.cookies.remove(`${cookie.secure ? 'https' : 'http'}://${host}${cookie.path ?? '/'}`, cookie.name);
  }));

const clearTwitchStorage = (session: BrowserSession) => Promise.all(
  TWITCH_LOGIN_ORIGINS.map((origin) => session.clearStorageData({ origin, storages: [...TWITCH_STORAGES] })),
);

/** Removes every twitch.tv cookie and the storage of the Twitch login pages. */
export const forgetTwitchSession = async (session: BrowserSession): Promise<void> => {
  const cookies = await session.cookies.get({ domain: 'twitch.tv' });
  await removeCookies(session, cookies.filter((cookie) => cookie.domain !== undefined && isTwitchDomain(cookie.domain)));
  await clearTwitchStorage(session);
};

/**
 * After a logout: removes every cookie (Twitch's, the third parties its pages load, and whatever is left of the
 * panel's) and the storage of the Twitch login pages. What the panel keeps in its own storage (the language) stays.
 */
export const forgetBrowsingData = async (session: BrowserSession): Promise<void> => {
  await removeCookies(session, await session.cookies.get({}));
  await clearTwitchStorage(session);
};
