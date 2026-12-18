export type TwilioCommsEmailInput = {
  accountSid: string;
  authToken: string;
  fromEmail: string;
  fromName: string;
  to: string;
  subject: string;
  text: string;
  html: string;
};

export async function sendTwilioCommsEmail(input: TwilioCommsEmailInput) {
  const response = await fetch('https://comms.twilio.com/v1/Emails', {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${input.accountSid}:${input.authToken}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: { address: input.fromEmail, name: input.fromName },
      to: [{ address: input.to }],
      content: { subject: input.subject, text: input.text, html: input.html },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const result = await response.json().catch(() => ({})) as { sid?: string; id?: string; message?: string; code?: string | number };
  if (!response.ok) {
    throw new Error(`${result.message ?? `Twilio Comms Email request failed (${response.status}).`}${result.code ? ` (Twilio ${result.code})` : ''}`);
  }
  return { id: result.sid ?? result.id ?? `twilio-email-${Date.now()}` };
}

/** Auth-only check so account verification never sends an email. */
export async function verifyTwilioEmailCredentials(accountSid: string, authToken: string) {
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}.json`, {
    headers: { authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { message?: string; code?: number };
    throw new Error(result.message ?? `Twilio account authentication failed (${response.status}).`);
  }
}
