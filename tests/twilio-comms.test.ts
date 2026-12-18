import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatTwilioCommsEmailError, sendTwilioCommsEmail } from '../src/lib/email/twilio-comms';

afterEach(() => vi.unstubAllGlobals());

describe('Twilio Comms email API', () => {
  it('gives Twilio-specific sender guidance instead of misleading SMTP 550 advice', () => {
    const message = formatTwilioCommsEmailError(new Error('550 sender address not verified'), 'AC-test');
    expect(message).toContain('AC-test@twilio.email');
    expect(message).toContain('verify your own sender/domain');
  });

  it('posts email content using server-side Basic auth and the supplied sender', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ sid: 'EM123' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await sendTwilioCommsEmail({
      accountSid: 'AC-test', authToken: 'do-not-expose', fromEmail: 'sender@example.com', fromName: 'Assurialis',
      to: 'recipient@example.com', subject: 'Subject', text: 'Plain', html: '<p>HTML</p>',
    });
    expect(result.id).toBe('EM123');
    expect(fetchMock).toHaveBeenCalledWith('https://comms.twilio.com/v1/Emails', expect.objectContaining({ method: 'POST' }));
    const [, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(request.headers).toEqual(expect.objectContaining({ 'content-type': 'application/json' }));
    expect(String(request.body)).toContain('sender@example.com');
    expect(String(request.body)).not.toContain('do-not-expose');
  });
});
