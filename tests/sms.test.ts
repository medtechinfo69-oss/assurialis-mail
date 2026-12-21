import { describe, expect, it, vi } from 'vitest';
import { createSmsProvider, isPermanentSmsSendError, isStop, isValidSmsToSenderId, normalizeSmsToSenderId, smsSegments } from '../src/lib/sms';

describe('SMS utilities', () => {
  it('validates SMS.to sender IDs against the provider format', () => {
    expect(isValidSmsToSenderId('Assurialis')).toBe(true);
    expect(isValidSmsToSenderId('Brand 1')).toBe(true);
    expect(normalizeSmsToSenderId('+21612345678')).toBe('21612345678');
    expect(isValidSmsToSenderId('+21612345678')).toBe(true);
    expect(isValidSmsToSenderId('Brand-Name')).toBe(false);
    expect(isValidSmsToSenderId('A'.repeat(12))).toBe(false);
  });

  it('recognizes STOP with optional SMS suffix only', () => {
    expect(isStop(' STOP SMS ')).toBe(true);
    expect(isStop('STOP please')).toBe(false);
  });
  it('classifies permanent provider configuration/credit errors', () => {
    expect(isPermanentSmsSendError(new Error('Invalid sender'))).toBe(true);
    expect(isPermanentSmsSendError(new Error('Sender ID can only contain alphanumeric characters and spaces.'))).toBe(true);
    expect(isPermanentSmsSendError(new Error('temporarily unavailable'))).toBe(false);
  });
  it('sends SMS.to SMS through its JSON API with bearer authentication', async () => {
    const mock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data: { message_id: 'smsto-1' } }), { status: 200 }));
    vi.stubGlobal('fetch', mock);
    try {
      const result = await createSmsProvider('sms_to', { apiKey: 'test-token' }).send('+21612345678', 'hello', 'Assurialis');
      expect(result.id).toBe('smsto-1');
      expect(mock).toHaveBeenCalledWith('https://api.sms.to/sms/send', expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ authorization: 'Bearer test-token', 'content-type': 'application/json' }),
        body: JSON.stringify({ sender_id: 'Assurialis', to: '+21612345678', message: 'hello' }),
      }));
    } finally { vi.unstubAllGlobals(); }
  });

  it('surfaces SMS.to API rejection messages', async () => {
    const mock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: false, message: 'Invalid API key' }), { status: 401 }));
    vi.stubGlobal('fetch', mock);
    try {
      await expect(createSmsProvider('sms_to', { apiKey: 'bad-token' }).send('+21612345678', 'hello', 'Brand')).rejects.toThrow('Invalid API key');
    } finally { vi.unstubAllGlobals(); }
  });

  it('parses SMS.to-style status receipt fields', () => {
    const parsed = createSmsProvider('sms_to').parseWebhook({ message_id: 'receipt-1', status: 'delivered', to: '+21612345678' });
    expect(parsed).toEqual({ id: 'receipt-1', status: 'delivered', phone: '+21612345678' });
  });

  it('estimates GSM and Unicode multipart segments', () => {
    expect(smsSegments('A'.repeat(161)).segments).toBe(2);
    expect(smsSegments('😀'.repeat(71)).segments).toBe(2);
  });
});
