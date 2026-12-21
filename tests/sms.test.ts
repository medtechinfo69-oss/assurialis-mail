import { describe, expect, it, vi } from 'vitest';
import { createSmsProvider, isPermanentSmsSendError, isStop, smsSegments, verifyVonageWebhookToken } from '../src/lib/sms';

describe('SMS utilities', () => {
  it('recognizes STOP with optional SMS suffix only', () => {
    expect(isStop(' STOP SMS ')).toBe(true);
    expect(isStop('STOP please')).toBe(false);
  });
  it('classifies permanent Vonage configuration/credit errors', () => {
    expect(isPermanentSmsSendError(new Error('Invalid sender'))).toBe(true);
    expect(isPermanentSmsSendError(new Error('Bad Callback Url :: Unparseable URL'))).toBe(true);
    expect(isPermanentSmsSendError(new Error('temporarily unavailable'))).toBe(false);
  });
  it('sends Vonage SMS with the configured credentials and normalizes recipient number', async () => {
    const mock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ 'message-id': 'v-1', status: '0' }] }), { status: 200 }));
    vi.stubGlobal('fetch', mock);
    try {
      const result = await createSmsProvider('vonage', { apiKey: 'key', apiSecret: 'secret' }).send('+21612345678', 'hello', 'Assurialis');
      expect(result.id).toBe('v-1');
      const request = mock.mock.calls[0]?.[1] as RequestInit;
      expect(JSON.parse(String(request.body))).toMatchObject({ api_key: 'key', api_secret: 'secret', to: '21612345678', text: 'hello', from: 'Assurialis' });
    } finally { vi.unstubAllGlobals(); }
  });
  it('adds an authenticated status callback URL to Vonage send requests when APP_URL is set', async () => {
    const oldAppUrl = process.env.APP_URL;
    process.env.APP_URL = 'https://app.example.test';
    const mock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ 'message-id': 'v-2', status: '0' }] }), { status: 200 }));
    vi.stubGlobal('fetch', mock);
    try {
      await createSmsProvider('vonage', { apiKey: 'key', apiSecret: 'secret' }).send('+21612345678', 'hello', 'Brand');
      const request = mock.mock.calls[0]?.[1] as RequestInit;
      const payload = JSON.parse(String(request.body)) as { callback: string };
      const callback = new URL(payload.callback);
      expect(callback.origin).toBe('https://app.example.test');
      expect(callback.pathname).toMatch(/^\/api\/webhooks\/sms\/[a-f0-9]{64}$/);
      const token = callback.pathname.split('/').at(-1) ?? null;
      expect(verifyVonageWebhookToken(token, 'secret')).toBe(true);
      expect(verifyVonageWebhookToken(token, 'wrong-secret')).toBe(false);
    } finally {
      if (oldAppUrl === undefined) delete process.env.APP_URL; else process.env.APP_URL = oldAppUrl;
      vi.unstubAllGlobals();
    }
  });

  it('parses native Vonage delivery receipt fields', () => {
    const parsed = createSmsProvider('vonage').parseWebhook({ messageId: 'receipt-1', status: 'delivered', msisdn: '21612345678' });
    expect(parsed).toEqual({ id: 'receipt-1', status: 'delivered', phone: '21612345678' });
  });

  it('estimates GSM and Unicode multipart segments', () => {
    expect(smsSegments('A'.repeat(161)).segments).toBe(2);
    expect(smsSegments('😀'.repeat(71)).segments).toBe(2);
  });
});
