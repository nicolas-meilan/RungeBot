import type { IncomingMessage } from 'http';
import { describe, expect, it } from 'vitest';
import { isLocalRequest, isSameOriginWrite, readCookie } from '../../../apps/server/src/modules/api/requests';
import { isLocalPath } from '@twitch-bot/twitch/panelLogin';

const requestFrom = (remoteAddress: string | undefined, headers: Record<string, string> = {}, method = 'GET') => (
  { socket: { remoteAddress }, headers, method } as unknown as IncomingMessage
);

describe('isLocalRequest', () => {
  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('accepts requests from %s to a local host', (address) => {
    for (const host of ['localhost:6789', '127.0.0.1:6789', '[::1]:6789', 'localhost']) {
      expect(isLocalRequest(requestFrom(address, { host }))).toBe(true);
    }
  });

  it.each([
    ['192.168.0.10', 'localhost:6789'],
    ['::ffff:10.0.0.2', '127.0.0.1'],
    [undefined, 'localhost'],
    ['127.0.0.1', 'evil.test:6789'],
    ['127.0.0.1', ''],
  ])('refuses requests from %s to %s', (address, host) => {
    expect(isLocalRequest(requestFrom(address, host ? { host } : {}))).toBe(false);
  });
});

describe('isSameOriginWrite', () => {
  it('lets reads and requests without Origin through, and writes only from the same host', () => {
    expect(isSameOriginWrite(requestFrom('1.2.3.4', { origin: 'http://evil.test', host: 'a:1' }, 'GET'))).toBe(true);
    expect(isSameOriginWrite(requestFrom('1.2.3.4', { host: 'a:1' }, 'POST'))).toBe(true);
    expect(isSameOriginWrite(requestFrom('1.2.3.4', { origin: 'http://a:1', host: 'a:1' }, 'DELETE'))).toBe(true);
    expect(isSameOriginWrite(requestFrom('1.2.3.4', { origin: 'http://evil.test', host: 'a:1' }, 'POST'))).toBe(false);
    expect(isSameOriginWrite(requestFrom('1.2.3.4', { origin: 'null', host: 'a:1' }, 'PUT'))).toBe(false);
  });
});

describe('readCookie', () => {
  it('reads one cookie by name', () => {
    expect(readCookie(requestFrom('', { cookie: 'a=1; twitch_bot_session=abc; b=2' }), 'twitch_bot_session')).toBe('abc');
    expect(readCookie(requestFrom(''), 'twitch_bot_session')).toBeUndefined();
  });
});

describe('isLocalPath', () => {
  it.each([['/', true], ['/panel?x=1', true], ['//evil.test', false], ['/\\evil.test', false], ['https://evil.test', false], ['/a b', false], [3, false]])(
    '%s → %s', (value, expected) => expect(isLocalPath(value)).toBe(expected),
  );
});
