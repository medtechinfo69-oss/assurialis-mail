import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
function encryptionKey() {
  const raw = process.env.SENDER_SECRET_ENCRYPTION_KEY;
  if (!raw) throw new Error('SENDER_SECRET_ENCRYPTION_KEY must be configured.');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new Error('SENDER_SECRET_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  return key;
}
export function encryptSecret(plaintext: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return { encrypted: Buffer.concat([ciphertext, cipher.getAuthTag()]).toString('base64'), iv: iv.toString('hex') };
}
export function decryptSecret(encrypted: string, ivHex: string) {
  const raw = Buffer.from(encrypted, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(raw.subarray(-16));
  return Buffer.concat([decipher.update(raw.subarray(0, -16)), decipher.final()]).toString('utf8');
}
