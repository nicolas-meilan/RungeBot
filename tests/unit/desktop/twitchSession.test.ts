import { describe, expect, it, vi } from 'vitest';
import {
  forgetBrowsingData, forgetTwitchSession, isBotLoginUrl, isLogoutRequest, type BrowserSession,
} from '../../../apps/desktop/src/twitchSession';

const APP = 'http://localhost:6789';

describe('isBotLoginUrl', () => {
  it('matches only the server login of a bot account', () => {
    expect(isBotLoginUrl(`${APP}/auth/twitch/login?role=bot&username=botty&channel=streamer&returnTo=%2F`, APP)).toBe(true);
    expect(isBotLoginUrl(`${APP}/auth/twitch/login?role=broadcaster&username=streamer&returnTo=%2F`, APP)).toBe(false);
    expect(isBotLoginUrl(`${APP}/auth/twitch/panel?returnTo=%2F`, APP)).toBe(false);
    expect(isBotLoginUrl('http://localhost:5173/auth/twitch/login?role=bot', APP)).toBe(false);
    expect(isBotLoginUrl('not a url', APP)).toBe(false);
  });
});

describe('forgetTwitchSession', () => {
  it('removes the twitch.tv cookies and the login pages storage, and nothing else', async () => {
    const remove = vi.fn<BrowserSession['cookies']['remove']>(async () => undefined);
    const clearStorageData = vi.fn<BrowserSession['clearStorageData']>(async () => undefined);
    const session: BrowserSession = {
      cookies: {
        get: async () => [
          { name: 'auth-token', domain: '.twitch.tv', path: '/', secure: true },
          { name: 'login', domain: 'id.twitch.tv', path: '/oauth2', secure: true },
          { name: 'plain', domain: 'www.twitch.tv' },
          { name: 'panel', domain: 'localhost', path: '/', secure: false },
          { name: 'lookalike', domain: '.nottwitch.tv', path: '/', secure: true },
          { name: 'nodomain' },
        ],
        remove,
      },
      clearStorageData,
    };

    await forgetTwitchSession(session);

    expect(remove.mock.calls).toEqual([
      ['https://twitch.tv/', 'auth-token'],
      ['https://id.twitch.tv/oauth2', 'login'],
      ['http://www.twitch.tv/', 'plain'],
    ]);
    expect(clearStorageData.mock.calls.map(([options]) => options.origin)).toEqual([
      'https://id.twitch.tv',
      'https://auth.twitch.tv',
      'https://www.twitch.tv',
    ]);
  });
});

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
