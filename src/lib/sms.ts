import { createHmac, timingSafeEqual } from 'node:crypto';
import { decryptSecret } from '@/lib/security';

export type SmsStatus = 'queued' | 'sent' | 'delivered' | 'failed' | 'undelivered';
export interface SmsProvider {
  send(to: string, body: string, senderId: string, template?: { contentSid: string; contentVariables?: Record<string, string> }): Promise<{ id: string }>;
  getStatus(id: string): Promise<SmsStatus>;
  parseWebhook(body: unknown): { id?: string; status: SmsStatus; phone?: string };
}

const mapStatus = (value: string): SmsStatus => {
  const s = value.toLowerCase();
  if (['delivered', 'sent', 'queued', 'failed', 'undelivered'].includes(s)) return s as SmsStatus;
  if (['accepted', 'scheduled', 'sending'].includes(s)) return 'queued';
  return 'failed';
};
export async function getConfiguredSmsProvider() {
  const { prisma } = await import('@/lib/prisma');
  const row = await prisma.providerConfig.findFirst({ where: { channel: 'sms', isDefault: true } });
  if (row?.encryptedCredentials) {
    const credentials = JSON.parse(decryptSecret(row.encryptedCredentials)) as Record<string, string>;
    return { kind: row.provider, credentials };
  }
  return { kind: process.env.SMS_PROVIDER ?? 'generic', credentials: {} as Record<string, string> };
}

export function isPermanentSmsSendError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /572006|Invalid template name|Trial accounts can only use predefined SMS templates/i.test(message);
}

export function createSmsProvider(kind = process.env.SMS_PROVIDER ?? 'generic', credentials: Record<string, string> = {}): SmsProvider {
  return {
    async send(to, body, senderId, template) {
      if (kind === 'twilio') {
        const sid = credentials.accountSid ?? process.env.TWILIO_ACCOUNT_SID, token = credentials.authToken ?? process.env.TWILIO_AUTH_TOKEN;
        if (!sid || !token) throw new Error('Twilio credentials are not configured.');
        const data = new URLSearchParams({ To: to, From: senderId });
        if (template?.contentSid?.startsWith('NAME:')) {
          // Twilio trial-only preset template names are sent in Body, never as campaign text.
          data.set('Body', template.contentSid.slice('NAME:'.length));
        } else if (template?.contentSid) {
          data.set('ContentSid', template.contentSid);
          if (template.contentVariables && Object.keys(template.contentVariables).length) {
            data.set('ContentVariables', JSON.stringify(template.contentVariables));
          }
        } else {
          data.set('Body', body);
        }
        if (process.env.APP_URL) data.set('StatusCallback', new URL('/api/webhooks/sms', process.env.APP_URL).toString());
        const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, { method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' }, body: data });
        const j = await r.json() as { sid?: string; message?: string; code?: number | string };
        if (!r.ok || !j.sid) throw new Error(`${j.message ?? 'Twilio send failed.'}${j.code ? ` (Twilio ${j.code})` : ''}`);
        return { id: j.sid };
      }
      if (kind === 'vonage') {
        const key = credentials.apiKey ?? process.env.VONAGE_API_KEY, secret = credentials.apiSecret ?? process.env.VONAGE_API_SECRET;
        if (!key || !secret) throw new Error('Vonage credentials are not configured.');
        const r = await fetch('https://rest.nexmo.com/sms/json', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ api_key: key, api_secret: secret, to: to.replace('+',''), from: senderId, text: body }) });
        const j = await r.json() as { messages?: { 'message-id'?: string; status?: string; 'error-text'?: string }[] };
        const msg = j.messages?.[0]; if (!r.ok || !msg?.['message-id'] || msg.status !== '0') throw new Error(msg?.['error-text'] ?? 'Vonage send failed.');
        return { id: msg['message-id'] };
      }
      const url = credentials.gatewayUrl ?? process.env.SMS_GATEWAY_URL, key = credentials.gatewayToken ?? process.env.SMS_GATEWAY_TOKEN;
      if (!url || !key) throw new Error('Generic SMS gateway credentials are not configured.');
      const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ to, body, from: senderId }) });
      const j = await r.json() as { id?: string }; if (!r.ok || !j.id) throw new Error('Generic SMS gateway send failed.'); return { id: j.id };
    },
    async getStatus() { return 'queued'; },
    parseWebhook(body) { const v = (body ?? {}) as Record<string, unknown>; return { id: String(v.MessageSid ?? v.message_uuid ?? v.id ?? ''), status: mapStatus(String(v.MessageStatus ?? v.status ?? 'failed')), phone: String(v.From ?? v.msisdn ?? v.phone ?? '') }; },
  };
}

const GSM = /^[\u0000-\u007f£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
export function smsSegments(text: string) {
  const gsm7 = GSM.test(text);
  const units = gsm7 ? [...text].reduce((n, c) => n + ("^{}\\[~]|€".includes(c) ? 2 : 1), 0) : [...text].length;
  const single = gsm7 ? 160 : 70, multi = gsm7 ? 153 : 67;
  return { encoding: gsm7 ? 'GSM-7' : 'Unicode', characters: [...text].length, segments: units <= single ? 1 : Math.ceil(units / multi) };
}
export function verifyTwilioWebhook(url: string, fields: Record<string, string>, signature: string | null, authToken: string) {
  if (!signature || !authToken) return false;
  const payload = url + Object.keys(fields).sort().map((key) => key + fields[key]).join('');
  const expected = createHmac('sha1', authToken).update(payload).digest('base64');
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifySmsWebhook(raw: string, signature: string | null, secret = process.env.SMS_WEBHOOK_SECRET) {
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function isStop(body: string) { return /^\s*STOP(?:\s+SMS)?\s*$/i.test(body); }
