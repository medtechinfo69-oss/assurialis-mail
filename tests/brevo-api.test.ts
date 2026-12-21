import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendBrevoEmail, verifyBrevoApiKey } from '../src/lib/email/brevo-api';
afterEach(() => vi.unstubAllGlobals());
describe('Brevo API integration', () => {
  it('verifies credentials against the account endpoint', async () => {
    const mock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 })); vi.stubGlobal('fetch', mock);
    await verifyBrevoApiKey('secret');
    expect(mock.mock.calls[0]?.[0]).toBe('https://api.brevo.com/v3/account');
  });
  it('sends transactional email through HTTPS API', async () => {
    const mock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messageId: '<id>' }), { status: 201 })); vi.stubGlobal('fetch', mock);
    const result = await sendBrevoEmail({ apiKey: 'secret', fromEmail: 'a@example.org', fromName: 'App', to: 'b@example.org', subject: 'Hi', text: 'Text', html: '<p>Text</p>' });
    expect(result.id).toBe('<id>');
    expect((mock.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ 'api-key': 'secret' });
  });
});
