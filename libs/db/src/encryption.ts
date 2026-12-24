import crypto from 'crypto';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { hideFromLogs } from '@runge-bot/core/utils/logSecrets';

const ALGORITHM = 'aes-256-gcm';
// The version names the algorithm and key of a stored value, so both can change later without breaking old values.
const FORMAT_VERSION = 'v1';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

/** The AES key: SHA-256 of ENCRYPTION_KEY, which the configuration requires to be long enough. */
const getKey = (): Buffer => crypto.createHash('sha256').update(getAppConfig().encryptionKey).digest();

/**
 * Encrypts text with ENCRYPTION_KEY (AES-256-GCM, a new random IV on every call).
 * The result is self-contained: "v1:<iv>:<auth tag>:<ciphertext>", each part in base64url.
 * What is encrypted is secret: from here on the logs hide it.
 */
export const encrypt = (text: string): string => {
  hideFromLogs(text);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv, { authTagLength: AUTH_TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [FORMAT_VERSION, iv, cipher.getAuthTag(), ciphertext]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join(':');
};

/** Decrypts a value from encrypt(). Throws when the value was changed or the key is different. The logs hide what it returns. */
export const decrypt = (payload: string): string => {
  const parts = payload.split(':');
  const [version, ivText, tagText, ciphertextText] = parts;
  const iv = Buffer.from(ivText || '', 'base64url');
  const tag = Buffer.from(tagText || '', 'base64url');
  if (
    parts.length !== 4
    || version !== FORMAT_VERSION
    || iv.length !== IV_BYTES
    || tag.length !== AUTH_TAG_BYTES
  ) {
    throw new Error('Unsupported encrypted value.');
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAuthTag(tag);
  const text = Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
  hideFromLogs(text);
  return text;
};
