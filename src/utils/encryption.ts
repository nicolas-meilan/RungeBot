import crypto from 'crypto';

const KEY = crypto.createHash('sha256').update(process.env.ENCRYPTION_KEY || '').digest();

export const createEncryptionIv = (): Buffer => crypto.randomBytes(16);

/** Encrypts text with ENCRYPTION_KEY; the IV must be stored next to the result to decrypt it. */
export const encrypt = (text: string, iv: Buffer): string => {
  const cipher = crypto.createCipheriv('aes-256-cbc', KEY, iv);
  const encrypted = cipher.update(text, 'utf8', 'hex');
  return encrypted + cipher.final('hex');
};

export const decrypt = (encryptedData: string, iv: string): string => {
  const decipher = crypto.createDecipheriv('aes-256-cbc', KEY, Buffer.from(iv, 'hex'));
  const decrypted = decipher.update(encryptedData, 'hex', 'utf8');
  return decrypted + decipher.final('utf8');
};
