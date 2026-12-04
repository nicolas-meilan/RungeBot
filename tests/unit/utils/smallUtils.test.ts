import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBroadcasterUsername, normalizeTwitchUsername } from '../../../src/utils/twitchUsername';
import { random } from '../../../src/utils/numbers';
import { createEncryptionIv, decrypt, encrypt } from '../../../src/utils/encryption';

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
  it('round-trips text, including unicode', () => {
    const iv = createEncryptionIv();
    const secret = 'token-ñ-💻-'.repeat(10);
    const encrypted = encrypt(secret, iv);
    expect(encrypted).not.toContain('token');
    expect(encrypted).toMatch(/^[0-9a-f]+$/);
    expect(decrypt(encrypted, iv.toString('hex'))).toBe(secret);
  });

  it('creates a random 16-byte IV every time, so equal texts encrypt differently', () => {
    const firstIv = createEncryptionIv();
    const secondIv = createEncryptionIv();
    expect(firstIv).toHaveLength(16);
    expect(firstIv.equals(secondIv)).toBe(false);
    expect(encrypt('same', firstIv)).not.toBe(encrypt('same', secondIv));
  });

  it('does not recover the original text with a different IV', () => {
    const secret = 'secret value that spans blocks';
    const encrypted = encrypt(secret, createEncryptionIv());
    let decrypted: string | undefined;
    try {
      decrypted = decrypt(encrypted, createEncryptionIv().toString('hex'));
    } catch {
      decrypted = undefined;
    }
    expect(decrypted).not.toBe(secret);
  });

  it('derives the key from ENCRYPTION_KEY, so another key cannot read the data', async () => {
    const iv = createEncryptionIv();
    const encrypted = encrypt('secret', iv);
    vi.resetModules();
    vi.stubEnv('ENCRYPTION_KEY', 'a-different-key');
    const other = await import('../../../src/utils/encryption');
    expect(() => other.decrypt(encrypted, iv.toString('hex'))).toThrow();
  });
});
