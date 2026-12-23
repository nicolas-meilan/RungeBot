import { describe, expect, it } from 'vitest';
import {
  decideNavigation, decideNewWindow, isAppUrl, isDocsUrl, isExternalUrl,
} from '../../../apps/desktop/src/navigation';

const APP = 'http://localhost:6789';

describe('decideNavigation (main window)', () => {
  it('keeps the panel inside the window', () => {
    expect(decideNavigation('http://localhost:6789/channels/1', APP)).toBe('allow');
    expect(decideNavigation('http://localhost:6789/auth/twitch/callback?code=x', APP)).toBe('allow');
  });

  it('never sends the window to Twitch: the logins use a code, authorized in the browser', () => {
    expect(decideNavigation('http://localhost:6789/auth/twitch/panel?returnTo=%2F', APP)).toBe('block');
    expect(decideNavigation('http://localhost:6789/auth/twitch/login?role=bot&username=botty', APP)).toBe('block');
    expect(decideNavigation('https://id.twitch.tv/oauth2/authorize?client_id=x', APP)).toBe('external');
    expect(decideNavigation('https://www.twitch.tv/activate?device-code=ABCDEFGH', APP)).toBe('external');
    expect(decideNavigation('https://www.twitch.tv/streamer', APP)).toBe('external');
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
  it('keeps the guide in the app and nothing else', () => {
    expect(decideNewWindow('http://localhost:6789/docs', APP)).toBe('docs');
    expect(decideNewWindow('http://localhost:6789/docs/commands#aliases', APP)).toBe('docs');
    expect(decideNewWindow('http://localhost:6789/docsx', APP)).toBe('external');
    expect(decideNewWindow('http://localhost:6789/overlay/abc', APP)).toBe('external');
    expect(decideNewWindow('http://localhost:6790/docs', APP)).toBe('external');
    expect(decideNewWindow('https://id.twitch.tv/', APP)).toBe('external');
    expect(decideNewWindow('file:///etc/passwd', APP)).toBe('block');
  });
});

describe('isAppUrl and isExternalUrl', () => {
  it('match the app origin exactly and only system-safe schemes', () => {
    expect(isAppUrl('http://localhost:6789/x', APP)).toBe(true);
    expect(isAppUrl('http://localhost:6790/x', APP)).toBe(false);
    expect(isAppUrl('garbage', APP)).toBe(false);
    expect(isDocsUrl('http://localhost:6789/docs?x=1', APP)).toBe(true);
    expect(isDocsUrl('http://localhost:6789/', APP)).toBe(false);
    expect(isExternalUrl('https://paypal.com')).toBe(true);
    expect(isExternalUrl('ms-settings:privacy')).toBe(false);
  });
});
