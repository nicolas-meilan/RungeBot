import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ENCRYPTION_KEY_FILE,
  EncryptionKeyError,
  loadEncryptionKey,
  type KeyProtector,
} from '../../../apps/desktop/src/encryptionKey';

/** A stand-in for safeStorage: "encrypts" by reversing and tagging, so the file never holds the key as is. */
const fakeProtector = (options: { available?: boolean; backend?: string; reEncrypt?: boolean } = {}) => {
  const calls = { encrypt: 0 };
  const protector: KeyProtector = {
    isAsyncEncryptionAvailable: async () => options.available ?? true,
    encryptStringAsync: async (text) => {
      calls.encrypt += 1;
      return Buffer.from(`enc:${[...text].reverse().join('')}`);
    },
    decryptStringAsync: async (encrypted) => {
      const text = encrypted.toString();
      if (!text.startsWith('enc:')) throw new Error('Error while decrypting the ciphertext provided');
      return { shouldReEncrypt: options.reEncrypt ?? false, result: [...text.slice(4)].reverse().join('') };
    },
    getSelectedStorageBackend: options.backend ? () => options.backend as string : undefined,
  };
  return { protector, calls };
};

let dir: string;
const keyFile = () => path.join(dir, ENCRYPTION_KEY_FILE);

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runge-key-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('loadEncryptionKey', () => {
  it('creates a 32-byte key on the first run, keeps it encrypted, and reads the same key later', async () => {
    const { protector } = fakeProtector();
    const first = await loadEncryptionKey(dir, protector);
    expect(first).toMatchObject({ created: true, weaklyProtected: false });
    expect(first.key).toMatch(/^[0-9a-f]{64}$/);
    expect(fs.readFileSync(keyFile(), 'utf8')).not.toContain(first.key);

    const second = await loadEncryptionKey(dir, protector);
    expect(second).toEqual({ key: first.key, created: false, weaklyProtected: false });
  });

  it('never replaces a key it cannot read', async () => {
    fs.writeFileSync(keyFile(), JSON.stringify({ version: 1, encrypted: true, key: Buffer.from('garbage').toString('base64') }));
    const before = fs.readFileSync(keyFile(), 'utf8');
    await expect(loadEncryptionKey(dir, fakeProtector().protector)).rejects.toBeInstanceOf(EncryptionKeyError);
    expect(fs.readFileSync(keyFile(), 'utf8')).toBe(before);

    fs.writeFileSync(keyFile(), '{ broken');
    await expect(loadEncryptionKey(dir, fakeProtector().protector)).rejects.toThrow(/cannot be read/);
    fs.writeFileSync(keyFile(), JSON.stringify({ version: 2, key: 'x' }));
    await expect(loadEncryptionKey(dir, fakeProtector().protector)).rejects.toThrow(/unknown format/);
  });

  it('refuses an encrypted key while the system cannot decrypt', async () => {
    await loadEncryptionKey(dir, fakeProtector().protector);
    await expect(loadEncryptionKey(dir, fakeProtector({ available: false }).protector)).rejects.toThrow(/cannot decrypt it now/);
  });

  it('keeps the key in plain text, and says so, when the system has no encryption', async () => {
    const created = await loadEncryptionKey(dir, fakeProtector({ available: false }).protector);
    expect(created).toMatchObject({ created: true, weaklyProtected: true });
    expect(JSON.parse(fs.readFileSync(keyFile(), 'utf8'))).toEqual({ version: 1, encrypted: false, key: created.key });
    expect((await loadEncryptionKey(dir, fakeProtector({ available: false }).protector)).key).toBe(created.key);
  });

  it('reports a Linux system without a keyring as weak', async () => {
    const { weaklyProtected } = await loadEncryptionKey(dir, fakeProtector({ backend: 'basic_text' }).protector);
    expect(weaklyProtected).toBe(true);
  });

  it('saves the key again when the system rotated its own key', async () => {
    const { key } = await loadEncryptionKey(dir, fakeProtector().protector);
    const { protector, calls } = fakeProtector({ reEncrypt: true });
    expect((await loadEncryptionKey(dir, protector)).key).toBe(key);
    expect(calls.encrypt).toBe(1);
  });
});
