import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

function campaignSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('AUTH_SECRET doit contenir au moins 32 caractères.');
  return secret;
}

export function sha256Hex(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Stable, purpose-separated opaque tokens; only their SHA-256 hashes are persisted. */
export function deriveCampaignToken(purpose: 'unsubscribe' | 'tracking' | 'consent', deliveryId: string) {
  return createHmac('sha256', campaignSecret()).update(`assurialis:campaign:${purpose}:${deliveryId}`).digest('base64url');
}

export function signTrackedLink(token: string, blockId: string, targetUrl: string) {
  return createHmac('sha256', campaignSecret()).update(`assurialis:click:${token}:${blockId}:${targetUrl}`).digest('hex');
}

export function verifyTrackedLinkSignature(token: string, blockId: string, targetUrl: string, signature: string) {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  let expected: string;
  try { expected = signTrackedLink(token, blockId, targetUrl); }
  catch { return false; }
  const left = Buffer.from(expected, 'hex');
  const right = Buffer.from(signature, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Expected header is `sha256=<hex>`; timestamp is Unix seconds and is included in the MAC. */
export function verifyMailWebhookSignature({
  rawBody,
  timestamp,
  signature,
  now = Date.now(),
}: { rawBody: string; timestamp: string | null; signature: string | null; now?: number }) {
  const secret = process.env.MAIL_WEBHOOK_SECRET;
  if (!secret || secret.length < 32 || !timestamp || !signature) return false;
  if (!/^\d{10}$/.test(timestamp)) return false;
  const timestampMs = Number(timestamp) * 1000;
  if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > 5 * 60 * 1000) return false;
  const supplied = signature.replace(/^sha256=/i, '');
  if (!/^[a-f0-9]{64}$/i.test(supplied)) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest();
  const actual = Buffer.from(supplied, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function getPublicAppOrigin() {
  const raw = process.env.APP_URL?.trim() || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '');
  if (!raw) throw new Error('APP_URL doit être configurée avant toute campagne.');
  const parsed = new URL(raw);
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('APP_URL doit être une origine HTTPS sans chemin, identifiants, paramètres ni fragment.');
  }
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:') {
    throw new Error('APP_URL doit utiliser HTTPS en production.');
  }
  if (!['https:', 'http:'].includes(parsed.protocol)) throw new Error('Protocole APP_URL invalide.');
  return parsed.origin;
}
