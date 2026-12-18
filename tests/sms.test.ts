import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isPermanentSmsSendError, isStop, smsSegments, verifyTwilioWebhook } from '../src/lib/sms';

describe('SMS compliance and provider utilities', () => {
  it('recognizes STOP with optional SMS suffix only', () => {
    expect(isStop(' STOP SMS ')).toBe(true);
    expect(isStop('STOP please')).toBe(false);
  });

  it('classifies Twilio trial template errors as permanent instead of endlessly retrying', () => {
    expect(isPermanentSmsSendError(new Error('Invalid template name. Trial accounts can only use predefined SMS templates. (Twilio 572006)'))).toBe(true);
    expect(isPermanentSmsSendError(new Error('Twilio service temporarily unavailable'))).toBe(false);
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
