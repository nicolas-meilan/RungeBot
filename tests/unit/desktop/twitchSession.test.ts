import { describe, expect, it, vi } from 'vitest';
import {
  forgetBrowsingData, isLogoutRequest, type BrowserSession,
} from '../../../apps/desktop/src/twitchSession';

const APP = 'http://localhost:6789';

describe('isLogoutRequest', () => {
  it('matches only a successful logout of the panel', () => {
    const logout = { method: 'POST', url: `${APP}/api/session/logout`, statusCode: 204 };
    expect(isLogoutRequest(logout, APP)).toBe(true);
    expect(isLogoutRequest({ ...logout, statusCode: 401 }, APP)).toBe(false);
    expect(isLogoutRequest({ ...logout, statusCode: 403 }, APP)).toBe(false);
    expect(isLogoutRequest({ ...logout, method: 'GET' }, APP)).toBe(false);
    expect(isLogoutRequest({ ...logout, url: 'http://localhost:5173/api/session/logout' }, APP)).toBe(false);
    expect(isLogoutRequest({ ...logout, url: `${APP}/api/session` }, APP)).toBe(false);
  });
});

describe('forgetBrowsingData', () => {
  it('removes every cookie and the login pages storage', async () => {
    const get = vi.fn<BrowserSession['cookies']['get']>(async () => [
      { name: 'auth-token', domain: '.twitch.tv', path: '/', secure: true },
      { name: 'UID', domain: '.scorecardresearch.com', path: '/', secure: true },
      { name: 'runge_bot_session', domain: 'localhost', path: '/', secure: false },
      { name: 'nodomain' },
    ]);
    const remove = vi.fn<BrowserSession['cookies']['remove']>(async () => undefined);
    const clearStorageData = vi.fn<BrowserSession['clearStorageData']>(async () => undefined);

    await forgetBrowsingData({ cookies: { get, remove }, clearStorageData });

    expect(get).toHaveBeenCalledWith({});
    expect(remove.mock.calls).toEqual([
      ['https://twitch.tv/', 'auth-token'],
      ['https://scorecardresearch.com/', 'UID'],
      ['http://localhost/', 'runge_bot_session'],
    ]);
    expect(clearStorageData.mock.calls.map(([options]) => options.origin)).toEqual([
      'https://id.twitch.tv',
      'https://auth.twitch.tv',
      'https://www.twitch.tv',
    ]);
  });
});
