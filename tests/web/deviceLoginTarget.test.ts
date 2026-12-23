import { afterEach, describe, expect, it } from 'vitest';
import {
  deviceLoginRequestOf, isOtherAccount, loginUrlOf, returnPathOf,
} from '../../apps/web/src/session/deviceLogin';

afterEach(() => { window.history.pushState({}, '', '/'); });

describe('login targets', () => {
  it('in a browser, link to the server route that goes to Twitch and back', () => {
    expect(loginUrlOf({ kind: 'panel', returnTo: '/channels/x?tab=y' })).toBe('/auth/twitch/panel?returnTo=%2Fchannels%2Fx%3Ftab%3Dy');
    expect(loginUrlOf({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer', returnTo: '/setup' }))
      .toBe('/auth/twitch/login?role=bot&username=botty&channel=streamer&returnTo=%2Fsetup');
  });

  it('ask the server for a code with only what it needs', () => {
    expect(deviceLoginRequestOf({ kind: 'panel', returnTo: '/' })).toEqual({ kind: 'panel' });
    expect(deviceLoginRequestOf({ kind: 'account', role: 'broadcaster', username: 'streamer', returnTo: '/setup' }))
      .toEqual({ kind: 'account', role: 'broadcaster', username: 'streamer' });
    expect(deviceLoginRequestOf({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer', returnTo: '/setup' }))
      .toEqual({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer' });
  });

  it('know when the account that authorizes is not the person\'s own', () => {
    expect(isOtherAccount({ kind: 'account', role: 'bot', username: 'botty', channel: 'streamer', returnTo: '/' })).toBe(true);
    expect(isOtherAccount({ kind: 'account', role: 'bot', username: 'Streamer', channel: 'streamer', returnTo: '/' })).toBe(false);
    expect(isOtherAccount({ kind: 'account', role: 'broadcaster', username: 'streamer', returnTo: '/' })).toBe(false);
    expect(isOtherAccount({ kind: 'panel', returnTo: '/' })).toBe(false);
  });

  it('go back without the reason of an earlier failed login, keeping the rest of the address', () => {
    expect(returnPathOf('/setup?loginError=nope')).toBe('/setup');
    expect(returnPathOf('/channels/x?tab=y&loginError=nope#top')).toBe('/channels/x?tab=y#top');
    expect(returnPathOf('/')).toBe('/');
  });
});
