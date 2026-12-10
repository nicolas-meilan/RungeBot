import { describe, expect, it, vi } from 'vitest';
import { forgetTwitchSession, isBotLoginUrl, type BrowserSession } from '../../../apps/desktop/src/twitchSession';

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
