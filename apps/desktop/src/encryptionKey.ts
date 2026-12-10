import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The ENCRYPTION_KEY of the app's database (tokens and user variables). It is created on the first run and kept in
 * userData, encrypted by the operating system (Electron's safeStorage: DPAPI, the Keychain, libsecret/KWallet).
 * A key that exists is never replaced: without it, the stored tokens and variables cannot be read.
 */

/** File name of the key inside userData. */
export const ENCRYPTION_KEY_FILE = 'encryption-key.json';

const KEY_BYTES = 32;

/** The part of Electron's safeStorage this module uses. */
export interface KeyProtector {
  isAsyncEncryptionAvailable: () => Promise<boolean>;
  encryptStringAsync: (plainText: string) => Promise<Buffer>;
  /** `shouldReEncrypt`: the system changed its key, so the value is encrypted again and saved. */
  decryptStringAsync: (encrypted: Buffer) => Promise<{ shouldReEncrypt: boolean; result: string }>;
  /** Linux only: `basic_text` means there is no keyring and "encrypted" is close to plain text. */
  getSelectedStorageBackend?: () => string;
}

type StoredKey = { version: 1; encrypted: true; key: string } | { version: 1; encrypted: false; key: string };

export interface EncryptionKey {
  key: string;
  /** Created by this call (the first run). */
  created: boolean;
  /** Kept without real encryption from the system (Linux without a keyring). */
  weaklyProtected: boolean;
}

/** The key file exists but cannot be read. It is not replaced: the user has to restore it or move it away. */
export class EncryptionKeyError extends Error {
  constructor(readonly file: string, reason: string) {
    super(`The encryption key in ${file} cannot be read: ${reason}`);
    this.name = 'EncryptionKeyError';
  }
}

const isStoredKey = (value: unknown): value is StoredKey => {
  if (typeof value !== 'object' || value === null) return false;
  const stored = value as Record<string, unknown>;
  return stored.version === 1 && typeof stored.encrypted === 'boolean' && typeof stored.key === 'string' && stored.key !== '';
};

const isWeak = async (protector: KeyProtector) => (
  !await protector.isAsyncEncryptionAvailable() || protector.getSelectedStorageBackend?.() === 'basic_text'
);

const writeKey = async (file: string, key: string, protector: KeyProtector) => {
  const stored: StoredKey = await protector.isAsyncEncryptionAvailable()
    ? { version: 1, encrypted: true, key: (await protector.encryptStringAsync(key)).toString('base64') }
    : { version: 1, encrypted: false, key };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Written aside and renamed, so a crash never leaves half a key.
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, file);
};

const readKey = async (file: string, protector: KeyProtector): Promise<string> => {
  let stored: unknown;
  try {
    stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new EncryptionKeyError(file, error instanceof Error ? error.message : String(error));
  }
  if (!isStoredKey(stored)) throw new EncryptionKeyError(file, 'unknown format');
  if (!stored.encrypted) return stored.key;
  if (!await protector.isAsyncEncryptionAvailable()) throw new EncryptionKeyError(file, 'the system cannot decrypt it now');
  let decrypted: { shouldReEncrypt: boolean; result: string };
  try {
    decrypted = await protector.decryptStringAsync(Buffer.from(stored.key, 'base64'));
  } catch (error) {
    throw new EncryptionKeyError(file, error instanceof Error ? error.message : String(error));
  }
  if (decrypted.shouldReEncrypt) await writeKey(file, decrypted.result, protector);
  return decrypted.result;
};

/** Reads the key in `dir`, or creates it on the first run. Throws EncryptionKeyError if it exists but cannot be read. */
export const loadEncryptionKey = async (dir: string, protector: KeyProtector): Promise<EncryptionKey> => {
  const file = path.join(dir, ENCRYPTION_KEY_FILE);
  if (fs.existsSync(file)) {
    return { key: await readKey(file, protector), created: false, weaklyProtected: await isWeak(protector) };
  }
  const key = randomBytes(KEY_BYTES).toString('hex');
  await writeKey(file, key, protector);
  return { key, created: true, weaklyProtected: await isWeak(protector) };
};

/** Shortest key the server accepts (ENCRYPTION_KEY). */
const MIN_KEY_LENGTH = 32;

/** The text of a recovery key file: the key with a warning. parseRecoveryKey reads it back. */
export const formatRecoveryKey = (key: string): string => [
  '# RungeBot recovery key. Keep it secret: with it and a backup of the database, anyone can use the saved logins.',
  '# To use it on another computer: Help > Import recovery key.',
  key,
  '',
].join('\n');

/**
 * The key in a recovery key file, or in a .env file (its ENCRYPTION_KEY line: moving from `yarn start`). Undefined
 * when there is none, or it is too short or has spaces.
 */
export const parseRecoveryKey = (text: string): string | undefined => {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  const envLine = lines.find((line) => /^ENCRYPTION_KEY\s*=/.test(line));
  const raw = envLine
    ? envLine.slice(envLine.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
    : lines.length === 1 ? lines[0] : undefined;
  if (!raw || raw.length < MIN_KEY_LENGTH || /\s/.test(raw)) return undefined;
  return raw;
};

/**
 * Replaces the key in `dir` (importing a recovery key). The previous file is kept aside as
 * `encryption-key-<time>.json.bak`, so a mistake can be undone. Returns that file, if there was one.
 */
export const replaceEncryptionKey = async (
  dir: string,
  key: string,
  protector: KeyProtector,
  now: Date = new Date(),
): Promise<string | undefined> => {
  const file = path.join(dir, ENCRYPTION_KEY_FILE);
  let previous: string | undefined;
  if (fs.existsSync(file)) {
    previous = path.join(dir, `encryption-key-${now.getTime()}.json.bak`);
    fs.copyFileSync(file, previous);
  }
  await writeKey(file, key, protector);
  return previous;
};
