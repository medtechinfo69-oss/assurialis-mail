import { Message, SMTPClient } from 'emailjs';
import type { SenderIdentity } from '@prisma/client';
import { buildComplianceHeaders } from '@/lib/email/headers';
import { renderCampaignEmail, type CampaignEmailContent } from '@/lib/email/campaign-render';
import type { TemplateContact } from '@/lib/email/templates';
import { deriveCampaignToken, getPublicAppOrigin, signTrackedLink } from '@/lib/campaign-security';
import { isEmailAllowedByEnv, sanitizeHeaderValue } from '@/lib/email/smtp-accounts';
import { formatBrevoEmailError, sendBrevoEmail } from '@/lib/email/brevo-api';

export type CampaignSmtpTransport = {
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo?: string | null;
  providerPreset?: string;
};

export async function sendSmtpCampaignEmail({
  sender,
  smtpTransport,
  to,
  contact,
  content,
  deliveryId,
  messageId,
}: {
  sender: SenderIdentity | null;
  smtpTransport?: CampaignSmtpTransport | null;
  to: string;
  contact: TemplateContact;
  content: CampaignEmailContent;
  deliveryId: string;
  messageId: string;
}) {
  let host: string;
  let port: number;
  let user: string;
  let password: string;
  let fromEmail: string;
  let fromNameRaw: string;
  let replyTo: string | null | undefined;

  if (smtpTransport) {
    host = smtpTransport.host.trim();
    port = smtpTransport.port;
    user = smtpTransport.username.trim();
    password = smtpTransport.password;
    fromEmail = smtpTransport.fromEmail.trim().toLowerCase();
    fromNameRaw = smtpTransport.fromName;
    replyTo = smtpTransport.replyTo;
  } else {
    if ((process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase() !== 'smtp') {
      throw new Error('MAIL_PROVIDER doit valoir smtp pour les campagnes. Aucun envoi SES n’est effectué.');
    }
    if (!sender) throw new Error('Aucune identité expéditeur sélectionnée.');
    port = Number(process.env.SMTP_PORT);
    host = process.env.SMTP_HOST?.trim() ?? '';
    user = process.env.SMTP_USER?.trim() ?? '';
    password = process.env.SMTP_PASSWORD ?? '';
    if (!isEmailAllowedByEnv(sender.email)) {
      throw new Error('L’adresse expéditeur doit figurer dans SMTP_FROM_EMAIL ou SMTP_ALLOWED_FROM.');
    }
    fromEmail = sender.email;
    fromNameRaw = sender.displayName;
    replyTo = sender.replyTo;
  }

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !password) {
    throw new Error('La configuration SMTP est incomplète.');
  }
  const origin = getPublicAppOrigin();
  const unsubscribeToken = deriveCampaignToken('unsubscribe', deliveryId);
  const trackingToken = deriveCampaignToken('tracking', deliveryId);
  const unsubscribeUrl = new URL('/unsubscribe', origin);
  unsubscribeUrl.searchParams.set('token', unsubscribeToken);
  const oneClickUnsubscribeUrl = new URL('/api/unsubscribe', origin);
  oneClickUnsubscribeUrl.searchParams.set('token', unsubscribeToken);
  const openUrl = new URL('/api/track/open', origin);
  openUrl.searchParams.set('token', trackingToken);
  const render = renderCampaignEmail(content, {
    contact,
    unsubscribeUrl: unsubscribeUrl.toString(),
    trackingPixelUrl: openUrl.toString(),
    trackLink: (blockId, targetUrl) => {
      const url = new URL('/api/track/click', origin);
      url.searchParams.set('token', trackingToken);
      url.searchParams.set('block', blockId);
      url.searchParams.set('url', targetUrl);
      url.searchParams.set('signature', signTrackedLink(trackingToken, blockId, targetUrl));
      return url.toString();
    },
  });
  const headers = buildComplianceHeaders({
    replyTo,
    unsubscribeUrl: oneClickUnsubscribeUrl.toString(),
  });
  const fromName = sanitizeHeaderValue(fromNameRaw);
  if (smtpTransport?.providerPreset === 'brevo_email') {
    let result;
    try { result = await sendBrevoEmail({
      apiKey: password,
      fromEmail,
      fromName,
      to,
      subject: render.subject,
      text: render.text,
      html: render.html,
    }); } catch (error) { throw new Error(formatBrevoEmailError(error, fromEmail)); }
    return { messageId: result.id || messageId, subject: render.subject };
  }
  const message = new Message({
    from: `${fromName} <${fromEmail}>`,
    to,
    subject: render.subject,
    text: render.text,
    attachment: [{ data: render.html, alternative: true, contentType: 'text/html; charset=utf-8' }],
    ...headers,
    'Message-ID': `<${messageId}>`,
  });
  const cleanHost = host.trim().toLowerCase();
  const isSsl = port === 465;
  const client = new SMTPClient({
    host: cleanHost,
    port,
    user,
    password,
    ssl: isSsl ? { servername: cleanHost } : false,
    tls: !isSsl ? { servername: cleanHost } : false,
    timeout: 8_000,
    authentication: ['CRAM-MD5', 'PLAIN', 'LOGIN'],
  });
  try {
    await client.sendAsync(message);
  } finally {
    client.close();
  }
  return { messageId, subject: render.subject };
}
