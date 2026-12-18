import { describe, expect, it, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { effectiveDailyLimit, withinQuota } from '../src/lib/senders/quota';
import { smsSegments } from '../src/lib/sms/segments';
import { mapSpreadsheetRows } from '../src/lib/import/parse';
import { TwilioSmsProvider, VonageSmsProvider } from '../src/lib/sms/provider';

describe('SMS encoding/segments', () => {
  it('counts GSM-7 basic and extension characters', () => {
    expect(smsSegments('A'.repeat(160)).segments).toBe(1);
    expect(smsSegments('^'.repeat(81))).toMatchObject({ encoding: 'GSM-7', units: 162, segments: 2 });
  });
  it('uses Unicode segment sizes for accented non-GSM characters', () => {
    expect(smsSegments('漢'.repeat(71))).toMatchObject({ encoding: 'Unicode', units: 71, segments: 2 });
  });
  it('imports only E.164 phone values from optional phone columns', () => {
    const rows = mapSpreadsheetRows([['email','nom','prenom','phone'], ['person@example.test','Nom','Prénom','+33612345678'], ['other@example.test','Autre','Nom','0612345678']], { email: 0, nom: 1, prenom: 2, phoneNumber: 3, hasHeader: true });
    expect(rows.map(row => row.phoneNumber)).toEqual(['+33612345678', null]);
  });
});

describe('sender quota warm-up', () => {
  it('gradually increases daily quota and enforces both windows', () => {
    const start = new Date('2026-01-01T00:00:00Z');
    expect(effectiveDailyLimit({ dailyLimit: 1000, warmupStartedAt: start, now: start })).toBe(100);
    expect(effectiveDailyLimit({ dailyLimit: 1000, warmupStartedAt: start, now: new Date(start.getTime() + 8 * 86400_000) })).toBe(1000);
    expect(withinQuota({ dailyLimit: 100, hourlyLimit: 20, dailySent: 99, hourlySent: 20 })).toBe(false);
  });
});

describe('signed SMS webhooks', () => {
  afterEach(() => { delete process.env.TWILIO_AUTH_TOKEN; delete process.env.VONAGE_WEBHOOK_SECRET; });
  it('accepts signed STOP requests and rejects tampered requests', async () => {
    const secret = 'test-secret-long-enough'; process.env.TWILIO_AUTH_TOKEN = secret;
    const url = 'https://app.test/api/webhooks/sms/twilio';
    const params = new URLSearchParams({ From: '+33612345678', Body: 'STOP' });
    const signed = url + [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => k + v).join('');
    const signature = createHmac('sha1', secret).update(signed).digest('base64');
    const request = new Request(url, { method: 'POST', headers: { 'x-twilio-signature': signature } });
    const provider = new TwilioSmsProvider();
    expect(await provider.parseWebhook(request, params.toString())).toEqual({ kind: 'stop', phoneNumber: '+33612345678' });
    expect(await provider.parseWebhook(request, `${params.toString()}&Body=GO`)).toBeNull();
  });
  it('parses a signed Vonage delivery receipt', async () => {
    const secret = 'vonage-hook-secret'; process.env.VONAGE_WEBHOOK_SECRET = secret;
    const body = JSON.stringify({ messageId: 'abc123', status: 'delivered' });
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    const request = new Request('https://app.test/api/webhooks/sms/vonage', { headers: { 'x-vonage-signature': signature } });
    expect(await new VonageSmsProvider().parseWebhook(request, body)).toEqual({ kind: 'receipt', receipt: { providerMessageId: 'abc123', status: 'delivered', error: undefined } });
  });
});
