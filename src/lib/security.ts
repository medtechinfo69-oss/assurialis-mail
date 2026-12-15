import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function encryptionKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET doit contenir au moins 32 caractères.');
  return createHash('sha256').update(secret, 'utf8').digest();
}

/** Encrypts small application secrets before storing them in Postgres. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${ciphertext.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const [version, ivPart, tagPart, ciphertextPart] = payload.split('.');
  if (version !== 'v1' || !ivPart || !tagPart || ciphertextPart === undefined) {
    throw new Error('Secret chiffré invalide.');
  }
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivPart, 'base64'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextPart, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

/** AES-256-GCM payload format is compatible with WebCrypto: 12-byte IV + ciphertext + 16-byte tag. */
export function encryptBuffer(keyBase64: string, plaintext: Buffer): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyBase64, 'base64'), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, encrypted, cipher.getAuthTag()]);
}

export function decryptBuffer(keyBase64: string, payload: Buffer): Buffer {
  if (payload.length < 28) throw new Error('Fichier chiffré incomplet.');
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(payload.length - 16);
  const ciphertext = payload.subarray(12, payload.length - 16);
  const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyBase64, 'base64'), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function generateFileKey(): { keyBase64: string; ivBase64: string } {
  return { keyBase64: randomBytes(32).toString('base64'), ivBase64: randomBytes(12).toString('base64') };
}
