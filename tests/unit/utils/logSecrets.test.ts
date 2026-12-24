import { describe, expect, it } from 'vitest';
import { hideFromLogs, redactLogText } from '@runge-bot/core/utils/logSecrets';

describe('redactLogText', () => {
  it.each([
    ['Authorization: Bearer abc.DEF-123456', 'abc.DEF-123456'],
    ['PASS oauth:abcdef123456', 'abcdef123456'],
    ['{"access_token":"abc123","refresh_token": "def456"}', 'abc123'],
    ['{"access_token":"abc123","refresh_token": "def456"}', 'def456'],
    ['POST https://id.twitch.tv/oauth2/token?client_id=me&client_secret=zzz9&grant_type=x', 'zzz9'],
    ['GET /auth/twitch/callback?code=one-use&state=1', 'one-use'],
    ['x-goog-api-key: whatever', 'whatever'],
    ['TWITCH_USER_ACCESS_TOKEN=whatever', 'whatever'],
    ['Incorrect API key provided: sk-abcdefgh12345678.', 'sk-abcdefgh12345678'],
    ['key AIzaSyA1234567890abcdefghijklmn is not valid', 'AIzaSyA1234567890abcdefghijklmn'],
    ['GET /overlay/abcdefghijklmnopqrstuv_-x/config', 'abcdefghijklmnopqrstuv_-x'],
  ])('hides what looks like a secret: %s', (text, secret) => {
    expect(redactLogText(text)).toContain('[redacted]');
    expect(redactLogText(text)).not.toContain(secret);
  });

  it('hides the known values wherever they are, also encoded in an address, the longest first', () => {
    hideFromLogs('correct horse', 'correct horse battery', undefined, 'abc');
    expect(redactLogText('a correct horse battery, a correct horse, ?q=correct%20horse, abc')).toBe('a [redacted], a [redacted], ?q=[redacted], abc');
  });

  it('leaves the normal lines, and the login address the person has to open, as they are', () => {
    for (const text of [
      'Could not look up the overlay token: The database is locked',
      'Overlay events WebSocket ready at /events/<overlay token>.',
      'https://id.twitch.tv/oauth2/authorize?client_id=me&state=abc123&code_challenge=abcdef&code_challenge_method=S256&response_type=code',
    ]) expect(redactLogText(text)).toBe(text);
  });
});
