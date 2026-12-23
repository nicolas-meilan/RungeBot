/**
 * What a logout of the panel forgets: every cookie and the storage of Twitch's pages. Logins no longer show Twitch
 * in the app (they use a code), but versions before them logged in to Twitch in a window of the app, and what those
 * left goes with the next logout.
 */

/** Sites the Twitch login of older versions went through, in a window of the app. */
const TWITCH_LOGIN_ORIGINS: readonly string[] = ['https://id.twitch.tv', 'https://auth.twitch.tv', 'https://www.twitch.tv'];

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

/**
 * After a logout: removes every cookie (Twitch's, the third parties its pages load, and whatever is left of the
 * panel's) and the storage of the Twitch login pages. What the panel keeps in its own storage (the language) stays.
 */
export const forgetBrowsingData = async (session: BrowserSession): Promise<void> => {
  await removeCookies(session, await session.cookies.get({}));
  await clearTwitchStorage(session);
};
