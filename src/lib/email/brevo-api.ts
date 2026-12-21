export type BrevoEmailInput = {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  to: string;
  subject: string;
  text: string;
  html: string;
};

async function brevoRequest(path: string, apiKey: string, init: RequestInit = {}) {
  return fetch(`https://api.brevo.com/v3${path}`, {
    ...init,
    headers: { 'api-key': apiKey, accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...init.headers },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  });
}

export async function verifyBrevoApiKey(apiKey: string) {
  const response = await brevoRequest('/account', apiKey);
  if (!response.ok) {
    const detail = await response.json().catch(() => ({})) as { message?: string; code?: string };
    throw new Error(detail.message ?? `Brevo API key verification failed (${response.status}).`);
  }
}

export function formatBrevoEmailError(error: unknown, fromEmail?: string) {
  const message = error instanceof Error ? error.message : String(error ?? 'Brevo email request failed.');
  if (/sender|not verified|unverified|550|401|unauthorized/i.test(message)) {
    return `Brevo rejected the API key or sender. Verify the Brevo API key and validate the sender address${fromEmail ? ` (${fromEmail})` : ''} in Brevo. Provider response: ${message}`;
  }
  return message;
}

export async function sendBrevoEmail(input: BrevoEmailInput) {
  const response = await brevoRequest('/smtp/email', input.apiKey, {
    method: 'POST',
    body: JSON.stringify({
      sender: { email: input.fromEmail, name: input.fromName },
      to: [{ email: input.to }],
      subject: input.subject,
      textContent: input.text,
      htmlContent: input.html,
    }),
  });
  const result = await response.json().catch(() => ({})) as { messageId?: string; message?: string; code?: string };
  if (!response.ok) throw new Error(`${result.message ?? `Brevo email failed (${response.status}).`}${result.code ? ` (${result.code})` : ''}`);
  return { id: result.messageId ?? `brevo-${Date.now()}` };
}
