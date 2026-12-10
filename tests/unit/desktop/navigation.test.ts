import { describe, expect, it } from 'vitest';
import { decideNavigation, decideNewWindow, isAppUrl, isExternalUrl } from '../../../apps/desktop/src/navigation';

const APP = 'http://localhost:6789';

describe('decideNavigation', () => {
  it('keeps the panel and the Twitch login inside the window', () => {
    expect(decideNavigation('http://localhost:6789/channels/1', APP)).toBe('allow');
    expect(decideNavigation('http://localhost:6789/auth/twitch/callback?code=x', APP)).toBe('allow');
    expect(decideNavigation('https://id.twitch.tv/oauth2/authorize?client_id=x', APP)).toBe('allow');
    expect(decideNavigation('https://www.twitch.tv/login', APP)).toBe('allow');
    expect(decideNavigation('https://auth.twitch.tv/authorize?client_id=x&force_verify=true', APP)).toBe('allow');
  });

  it('sends other web and mail links to the system', () => {
    expect(decideNavigation('https://github.com/nicolas-meilan/RungeBot', APP)).toBe('external');
    expect(decideNavigation('http://id.twitch.tv/oauth2/authorize', APP)).toBe('external');
    expect(decideNavigation('https://twitch.tv.evil.test/', APP)).toBe('external');
    expect(decideNavigation('https://dashboard.twitch.tv/', APP)).toBe('external');
    expect(decideNavigation('http://localhost:5173/', APP)).toBe('external');
    expect(decideNavigation('http://127.0.0.1:6789/', APP)).toBe('external');
    expect(decideNavigation('mailto:someone@example.com', APP)).toBe('external');
  });

  it('blocks any other scheme and broken URLs', () => {
    for (const url of ['file:///C:/Windows/win.ini', 'javascript:alert(1)', 'data:text/html,hi', 'not a url', '']) {
      expect(decideNavigation(url, APP)).toBe('block');
    }
  });
});

describe('decideNewWindow', () => {
  it('never opens a window inside the app', () => {
    expect(decideNewWindow('http://localhost:6789/overlay/abc')).toBe('external');
    expect(decideNewWindow('https://id.twitch.tv/')).toBe('external');
    expect(decideNewWindow('file:///etc/passwd')).toBe('block');
  });
});

describe('isAppUrl and isExternalUrl', () => {
  it('match the app origin exactly and only system-safe schemes', () => {
    expect(isAppUrl('http://localhost:6789/x', APP)).toBe(true);
    expect(isAppUrl('http://localhost:6790/x', APP)).toBe(false);
    expect(isAppUrl('garbage', APP)).toBe(false);
    expect(isExternalUrl('https://paypal.com')).toBe(true);
    expect(isExternalUrl('ms-settings:privacy')).toBe(false);
  });
});
