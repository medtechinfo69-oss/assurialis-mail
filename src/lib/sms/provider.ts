import { createHmac, timingSafeEqual } from 'node:crypto';
import { getPublicAppOrigin } from '@/lib/campaign-security';

export type SmsDeliveryReceipt = { providerMessageId: string; status: 'queued' | 'sent' | 'delivered' | 'failed' | 'undelivered'; error?: string };
export type SmsWebhookEvent = { kind: 'receipt'; receipt: SmsDeliveryReceipt } | { kind: 'stop'; phoneNumber: string };

export interface SmsProvider {
  readonly name: string;
  send(input: { to: string; from: string; body: string }): Promise<{ providerMessageId: string; status: string }>;
  getStatus(providerMessageId: string): Promise<SmsDeliveryReceipt>;
  parseWebhook(request: Request, rawBody: string): Promise<SmsWebhookEvent | null>;
}

export class TemporarySmsError extends Error {}
export class PermanentSmsError extends Error {}
export class AmbiguousSmsError extends Error {}

export function e164(value: string) { return /^\+[1-9]\d{7,14}$/.test(value); }

export { smsSegments } from './segments';

function requireEnv(name: string) { const value = process.env[name]?.trim(); if (!value) throw new PermanentSmsError(`Configuration requise : ${name}.`); return value; }
async function requestJson(url: string, init: RequestInit) {
  let response: Response;
  try { response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) }); }
  catch (error) { throw new TemporarySmsError(error instanceof Error ? `SMS provider indisponible : ${error.message}`.slice(0, 400) : 'SMS provider indisponible.'); }
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const message = String(data.message ?? data.error ?? `SMS provider HTTP ${response.status}`).slice(0, 400);
    if (response.status === 429 || response.status >= 500) throw new TemporarySmsError(message);
    throw new PermanentSmsError(message);
  }
  return data;
}

export class TwilioSmsProvider implements SmsProvider {
  readonly name = 'twilio';
  private authToken: string;
  constructor() { this.authToken = requireEnv('TWILIO_AUTH_TOKEN'); }
  async send({ to, from, body }: { to: string; from: string; body: string }) {
    const sid = requireEnv('TWILIO_ACCOUNT_SID');
    const data = await requestJson(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${sid}:${this.authToken}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: to, From: from, Body: body, StatusCallback: new URL('/api/webhooks/sms/twilio', getPublicAppOrigin()).toString() }),
    });
    if (typeof data.sid !== 'string' || !data.sid) throw new AmbiguousSmsError('Résultat SMS incertain sans SID; aucun renvoi automatique. Vérifiez le fournisseur.');
    return { providerMessageId: data.sid, status: String(data.status) };
  }
  async getStatus(providerMessageId: string) {
    const sid = requireEnv('TWILIO_ACCOUNT_SID');
    const data = await requestJson(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages/${encodeURIComponent(providerMessageId)}.json`, { headers: { Authorization: `Basic ${Buffer.from(`${sid}:${this.authToken}`).toString('base64')}` } });
    return { providerMessageId, status: normalizeStatus(String(data.status ?? '')) ?? 'failed', error: typeof data.error_message === 'string' ? data.error_message : undefined };
  }
  async parseWebhook(request: Request, rawBody: string): Promise<SmsWebhookEvent | null> {
    const signature = request.headers.get('x-twilio-signature') ?? '';
    const url = request.url;
    const form = new URLSearchParams(rawBody);
    const signed = url + [...form.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => k + v).join('');
    const expected = createHmac('sha1', this.authToken).update(signed).digest('base64');
    if (!constantEqual(signature, expected)) return null;
    const status = normalizeStatus(form.get('MessageStatus') ?? form.get('SmsStatus') ?? '');
    if (status) return { kind: 'receipt', receipt: { providerMessageId: form.get('MessageSid') ?? '', status, error: form.get('ErrorMessage') ?? undefined } };
    const body = (form.get('Body') ?? '').trim().toUpperCase();
    const phone = form.get('From') ?? '';
    return body === 'STOP' && e164(phone) ? { kind: 'stop', phoneNumber: phone } : null;
  }
}

export class VonageSmsProvider implements SmsProvider {
  readonly name = 'vonage';
  async send({ to, from, body }: { to: string; from: string; body: string }) {
    const data = await requestJson('https://rest.nexmo.com/sms/json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ api_key: requireEnv('VONAGE_API_KEY'), api_secret: requireEnv('VONAGE_API_SECRET'), to: to.slice(1), from, text: body, callback: new URL('/api/webhooks/sms/vonage', getPublicAppOrigin()).toString() }) });
    const msg = Array.isArray(data.messages) && data.messages[0] && typeof data.messages[0] === 'object' ? data.messages[0] as Record<string, unknown> : {};
    if (String(msg.status ?? '') !== '0') throw new PermanentSmsError(String(msg['error-text'] ?? 'Vonage SMS refusé.'));
    if (typeof msg['message-id'] !== 'string' || !msg['message-id']) throw new AmbiguousSmsError('Réponse Vonage sans identifiant; résultat incertain, vérifiez le fournisseur avant tout renvoi.');
    return { providerMessageId: msg['message-id'], status: 'sent' };
  }
  async getStatus(providerMessageId: string) {
    const data = await requestJson(requireEnv('VONAGE_STATUS_URL'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ api_key: requireEnv('VONAGE_API_KEY'), api_secret: requireEnv('VONAGE_API_SECRET'), messageId: providerMessageId }) });
    return { providerMessageId, status: normalizeStatus(String(data.status ?? '')) ?? 'failed', error: typeof data.error === 'string' ? data.error : undefined };
  }
  async parseWebhook(request: Request, rawBody: string): Promise<SmsWebhookEvent | null> {
    const secret = requireEnv('VONAGE_WEBHOOK_SECRET');
    const signature = request.headers.get('x-vonage-signature') ?? '';
    if (!constantEqual(signature, createHmac('sha256', secret).update(rawBody).digest('hex'))) return null;
    const data = JSON.parse(rawBody) as Record<string, string>;
    const status = normalizeStatus(data.status ?? '');
    if (status) return { kind: 'receipt', receipt: { providerMessageId: data.messageId ?? '', status, error: data['err-code'] } };
    const phone = data.msisdn?.startsWith('+') ? data.msisdn : `+${data.msisdn ?? ''}`;
    return (data.keyword ?? '').toUpperCase() === 'STOP' && e164(phone) ? { kind: 'stop', phoneNumber: phone } : null;
  }
}

export class GenericHttpSmsProvider implements SmsProvider {
  readonly name = 'http';
  async send({ to, from, body }: { to: string; from: string; body: string }) {
    const url = requireEnv('SMS_HTTP_URL');
    const data = await requestJson(url, { method: 'POST', headers: { Authorization: `Bearer ${requireEnv('SMS_HTTP_API_KEY')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ to, from, message: body, callbackUrl: new URL('/api/webhooks/sms/http', getPublicAppOrigin()).toString() }) });
    const id = data.messageId ?? data.id;
    if (typeof id !== 'string' || !id) throw new AmbiguousSmsError('Réponse sans identifiant de message; résultat incertain, vérifiez le fournisseur avant tout renvoi.');
    return { providerMessageId: id, status: String(data.status ?? 'sent') };
  }
  async getStatus(providerMessageId: string) {
    const url = new URL(requireEnv('SMS_HTTP_STATUS_URL'));
    url.searchParams.set('id', providerMessageId);
    const data = await requestJson(url.toString(), { headers: { Authorization: `Bearer ${requireEnv('SMS_HTTP_API_KEY')}` } });
    return { providerMessageId, status: normalizeStatus(String(data.status ?? '')) ?? 'failed', error: typeof data.error === 'string' ? data.error : undefined };
  }
  async parseWebhook(request: Request, rawBody: string): Promise<SmsWebhookEvent | null> {
    const signature = request.headers.get('x-sms-signature') ?? '';
    if (!constantEqual(signature, createHmac('sha256', requireEnv('SMS_WEBHOOK_SECRET')).update(rawBody).digest('hex'))) return null;
    const data = JSON.parse(rawBody) as Record<string, string>;
    const status = normalizeStatus(data.status ?? '');
    if (status) return { kind: 'receipt', receipt: { providerMessageId: data.messageId ?? '', status, error: data.error } };
    const phone = data.from ?? '';
    return (data.keyword ?? '').toUpperCase() === 'STOP' && e164(phone) ? { kind: 'stop', phoneNumber: phone } : null;
  }
}

export function normalizeStatus(value: string): SmsDeliveryReceipt['status'] | null {
  const status = value.toLowerCase();
  if (['queued', 'accepted', 'scheduled'].includes(status)) return 'queued';
  if (['sent', 'sending', 'submitted'].includes(status)) return 'sent';
  if (['delivered', 'completed'].includes(status)) return 'delivered';
  if (['failed', 'rejected'].includes(status)) return 'failed';
  if (['undelivered', 'expired'].includes(status)) return 'undelivered';
  return null;
}
function constantEqual(a: string, b: string) { const x = Buffer.from(a); const y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
