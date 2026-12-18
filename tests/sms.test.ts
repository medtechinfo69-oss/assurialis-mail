import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createSmsProvider, isPermanentSmsSendError, isStop, smsSegments, verifyTwilioWebhook } from '../src/lib/sms';

describe('SMS compliance and provider utilities', () => {
  it('recognizes STOP with optional SMS suffix only', () => {
    expect(isStop(' STOP SMS ')).toBe(true);
    expect(isStop('STOP please')).toBe(false);
  });

  it('classifies Twilio trial template errors as permanent instead of endlessly retrying', () => {
    expect(isPermanentSmsSendError(new Error('Invalid template name. Trial accounts can only use predefined SMS templates. (Twilio 572006)'))).toBe(true);
    expect(isPermanentSmsSendError(new Error('Twilio service temporarily unavailable'))).toBe(false);
  });

  it('sends a Twilio Content template by SID and variables instead of passing the SID as Body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ sid: 'SM123' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const provider = createSmsProvider('twilio', { accountSid: 'AC-test', authToken: 'token' });
      await provider.send('+21612345678', 'unused free text', '+17372508034', { contentSid: `HX${'a'.repeat(32)}`, contentVariables: { '1': 'Nour' } });
      const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
      const params = new URLSearchParams(String(request.body));
      expect(params.get('ContentSid')).toBe(`HX${'a'.repeat(32)}`);
      expect(params.get('ContentVariables')).toBe(JSON.stringify({ '1': 'Nour' }));
      expect(params.has('Body')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sends Twilio trial preset template names as the template token in Body, not campaign text', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ sid: 'SM123' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const provider = createSmsProvider('twilio', { accountSid: 'AC-test', authToken: 'token' });
      await provider.send('+21612345678', 'custom text must not be sent', '+17372508034', { contentSid: 'NAME:sms_event_notifications' });
      const request = fetchMock.mock.calls[0]?.[1] as RequestInit;
      const params = new URLSearchParams(String(request.body));
      expect(params.get('Body')).toBe('sms_event_notifications');
      expect(params.has('ContentSid')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('estimates GSM and Unicode multipart segments', () => {
    expect(smsSegments('A'.repeat(161)).segments).toBe(2);
    expect(smsSegments('😀'.repeat(71)).segments).toBe(2);
  });

  it('validates Twilio request signatures and rejects tampering', () => {
    const url = 'https://assurialis-mail.vercel.app/api/webhooks/sms';
    const fields = { Body: 'STOP', From: '+21612345678' };
    const token = 'local-test-token';
    const signed = url + Object.keys(fields).sort().map((key) => key + fields[key]).join('');
    const signature = createHmac('sha1', token).update(signed).digest('base64');
    expect(verifyTwilioWebhook(url, fields, signature, token)).toBe(true);
    expect(verifyTwilioWebhook(url, { ...fields, Body: 'hello' }, signature, token)).toBe(false);
  });
});
