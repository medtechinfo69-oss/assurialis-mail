import { createHmac, timingSafeEqual } from 'node:crypto';
import { decryptSecret } from '@/lib/security';

export type SmsStatus = 'queued' | 'sent' | 'delivered' | 'failed' | 'undelivered';
export interface SmsProvider {
  send(to: string, body: string, senderId: string): Promise<{ id: string }>;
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
  return { kind: process.env.SMS_PROVIDER ?? 'sms_to', credentials: {} as Record<string, string> };
}

export function normalizeSmsToSenderId(value: string) {
  return value.trim().replace(/^\+/, '');
}

export function isValidSmsToSenderId(value: string) {
  return /^[A-Za-z0-9 ]{1,11}$/.test(normalizeSmsToSenderId(value));
}

export function isPermanentSmsSendError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /invalid|not authorized|insufficient credit|invalid sender|bad callback url|unauthorized|authentication|sender id.*(alphanumeric|characters)/i.test(message);
}


export function createSmsProvider(kind = process.env.SMS_PROVIDER ?? 'generic', credentials: Record<string, string> = {}): SmsProvider {
  return {
    async send(to, body, senderId) {
      if (kind === 'sms_to') {
        if (!isValidSmsToSenderId(senderId)) throw new Error('Sender ID SMS.to invalide : utilisez uniquement des lettres, chiffres et espaces (1 à 11 caractères) et un Sender ID autorisé.');
        const apiKey = credentials.apiKey ?? process.env.SMS_TO_API_KEY;
        if (!apiKey) throw new Error('Clé API SMS.to non configurée.');
        const response = await fetch('https://api.sms.to/sms/send', {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ sender_id: normalizeSmsToSenderId(senderId), to, message: body }),
          signal: AbortSignal.timeout(20_000),
        });
        const result = await response.json().catch(() => ({})) as Record<string, unknown> & { message?: string; success?: boolean | string; data?: Record<string, unknown> };
        const data = result.data && typeof result.data === 'object' ? result.data : result;
        const id = String(data.message_id ?? data.id ?? data.messageId ?? '');
        if (!response.ok || result.success === false || !id) throw new Error(String(result.message ?? `SMS.to a refusé l’envoi (HTTP ${response.status}).`));
        return { id };
      }
      const url = credentials.gatewayUrl ?? process.env.SMS_GATEWAY_URL, key = credentials.gatewayToken ?? process.env.SMS_GATEWAY_TOKEN;
      if (!url || !key) throw new Error('Generic SMS gateway credentials are not configured.');
      const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ to, body, from: senderId }) });
      const j = await r.json() as { id?: string }; if (!r.ok || !j.id) throw new Error('Generic SMS gateway send failed.'); return { id: j.id };
    },
    async getStatus() { return 'queued'; },
    parseWebhook(body) { const v = (body ?? {}) as Record<string, unknown>; return { id: String(v.MessageSid ?? v.message_uuid ?? v.messageId ?? v.message_id ?? v['message-id'] ?? v.id ?? ''), status: mapStatus(String(v.MessageStatus ?? v.status ?? 'failed')), phone: String(v.From ?? v.msisdn ?? v.to ?? v.phone ?? '') }; },
  };
}

const GSM = /^[\u0000-\u007f£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/;
export function smsSegments(text: string) {
  const gsm7 = GSM.test(text);
  const units = gsm7 ? [...text].reduce((n, c) => n + ("^{}\\[~]|€".includes(c) ? 2 : 1), 0) : [...text].length;
  const single = gsm7 ? 160 : 70, multi = gsm7 ? 153 : 67;
  return { encoding: gsm7 ? 'GSM-7' : 'Unicode', characters: [...text].length, segments: units <= single ? 1 : Math.ceil(units / multi) };
}
export function verifySmsWebhook(raw: string, signature: string | null, secret = process.env.SMS_WEBHOOK_SECRET) {
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function isStop(body: string) { return /^\s*STOP(?:\s+SMS)?\s*$/i.test(body); }
