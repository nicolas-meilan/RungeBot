import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBroadcasterUsername, normalizeTwitchUsername } from '../../../src/utils/twitchUsername';
import { random } from '../../../src/utils/numbers';
import { decrypt, encrypt } from '../../../src/utils/encryption';

describe('normalizeTwitchUsername', () => {
  it.each([
    ['Streamer', 'streamer'],
    ['  @Some_User_99  ', 'some_user_99'],
    ['a', 'a'],
    ['x'.repeat(25), 'x'.repeat(25)],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizeTwitchUsername(input)).toBe(expected);
  });

  it.each(['', '@', 'with space', 'dash-name', 'x'.repeat(26), '@@double', 'ñandú'])(
    'rejects %j',
    (input) => {
      expect(normalizeTwitchUsername(input)).toBeUndefined();
    },
  );
});

describe('getBroadcasterUsername', () => {
  it('reads BROADCAST_USERNAME at call time and normalizes it', () => {
    vi.stubEnv('BROADCAST_USERNAME', '@Other_Streamer');
    expect(getBroadcasterUsername()).toBe('other_streamer');
  });

  it('returns an empty string when the configured value is invalid or missing', () => {
    vi.stubEnv('BROADCAST_USERNAME', 'not valid!');
    expect(getBroadcasterUsername()).toBe('');
    vi.stubEnv('BROADCAST_USERNAME', undefined);
    expect(getBroadcasterUsername()).toBe('');
  });
});

describe('random', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns the lower bound when Math.random returns 0', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(random(5, 10)).toBe(5);
  });

  it('never reaches the upper bound (exclusive range)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.999999);
    expect(random(5, 10)).toBe(9);
  });

  it('always stays inside [from, to)', () => {
    for (let index = 0; index < 500; index += 1) {
      const value = random(-3, 4);
      expect(value).toBeGreaterThanOrEqual(-3);
      expect(value).toBeLessThan(4);
      expect(Number.isInteger(value)).toBe(true);
    }
  });
});

describe('encryption', () => {
  const tamper = (payload: string, index: number) => {
    const parts = payload.split(':');
    const bytes = Buffer.from(parts[index], 'base64url');
    bytes[0] ^= 1;
    parts[index] = bytes.toString('base64url');
    return parts.join(':');
  };

  it('round-trips text, including unicode and empty text', () => {
    const secret = 'token-ñ-💻-'.repeat(10);
    const encrypted = encrypt(secret);
    expect(encrypted).not.toContain('token');
    expect(encrypted).toMatch(/^v1:[\w-]{16}:[\w-]{22}:[\w-]+$/);
    expect(decrypt(encrypted)).toBe(secret);
    expect(decrypt(encrypt(''))).toBe('');
  });

  it('uses a new IV every time, so equal texts encrypt differently', () => {
    const first = encrypt('same');
    const second = encrypt('same');
    expect(first).not.toBe(second);
    expect(first.split(':')[1]).not.toBe(second.split(':')[1]);
  });

  it.each([[1, 'IV'], [2, 'auth tag'], [3, 'ciphertext']])('rejects a value with a changed %s', (index) => {
    const encrypted = encrypt('secret value');
    expect(() => decrypt(tamper(encrypted, index as number))).toThrow();
  });

  it.each([
    'plain text',
    'v2:aaaaaaaaaaaaaaaa:aaaaaaaaaaaaaaaaaaaaaa:aaaa',
    'v1:aaaa:aaaaaaaaaaaaaaaaaaaaaa:aaaa',
    'v1:aaaaaaaaaaaaaaaa:aaaa:aaaa',
    'v1:aaaaaaaaaaaaaaaa:aaaaaaaaaaaaaaaaaaaaaa:aaaa:extra',
  ])('rejects the unsupported value %j', (payload) => {
    expect(() => decrypt(payload)).toThrow('Unsupported encrypted value.');
  });

  it('derives the key from ENCRYPTION_KEY, so another key cannot read the data', async () => {
    const encrypted = encrypt('secret');
    vi.resetModules();
    vi.stubEnv('ENCRYPTION_KEY', 'a-different-key');
    const other = await import('../../../src/utils/encryption');
    expect(() => other.decrypt(encrypted)).toThrow();
  });
});
