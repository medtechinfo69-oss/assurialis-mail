import { Message, SMTPClient } from 'emailjs';
import type { SenderIdentity } from '@prisma/client';
import { buildComplianceHeaders } from '@/lib/email/headers';
import { renderCampaignEmail, type CampaignEmailContent } from '@/lib/email/campaign-render';
import type { TemplateContact } from '@/lib/email/templates';
import { deriveCampaignToken, getPublicAppOrigin, signTrackedLink } from '@/lib/campaign-security';

export async function sendSmtpCampaignEmail({
  sender,
  to,
  contact,
  content,
  deliveryId,
  messageId,
  smtpAccount,
  mailProvider,
}: {
  sender: SenderIdentity;
  mailProvider?: string;
  smtpAccount?: { host: string; port: number; username: string; password: string; fromName: string; fromEmail: string; id: string };
  to: string;
  contact: TemplateContact;
  content: CampaignEmailContent;
  deliveryId: string;
  messageId: string;
}) {
  if ((mailProvider || process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase() !== 'smtp') {
    throw new Error('MAIL_PROVIDER doit valoir smtp pour les campagnes. Aucun envoi SES n’est effectué.');
  }
  const port = smtpAccount?.port ?? Number(process.env.SMTP_PORT);
  const host = smtpAccount?.host.trim() ?? process.env.SMTP_HOST?.trim();
  const user = smtpAccount?.username.trim() ?? process.env.SMTP_USER?.trim();
  const password = smtpAccount?.password ?? process.env.SMTP_PASSWORD;
  const configuredFrom = (smtpAccount?.fromEmail ?? process.env.SMTP_FROM_EMAIL)?.trim().toLowerCase();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !password) {
    throw new Error('La configuration SMTP est incomplète.');
  }
  const senderDomain = sender.email.split('@')[1]?.toLowerCase();
  const fromIsAllowed = smtpAccount
    ? configuredFrom?.split('@')[1] === senderDomain
    : configuredFrom === sender.email.toLowerCase();
  if (!configuredFrom || !fromIsAllowed) throw new Error('L’adresse From doit correspondre à l’identité vérifiée ou à son domaine.');
  const origin = getPublicAppOrigin();
  const unsubscribeToken = deriveCampaignToken('unsubscribe', deliveryId);
  const trackingToken = deriveCampaignToken('tracking', deliveryId);
  const consentToken = deriveCampaignToken('consent', deliveryId);
  const consentUrl = new URL('/consent', origin);
  consentUrl.searchParams.set('token', consentToken);
  const unsubscribeUrl = new URL('/unsubscribe', origin);
  unsubscribeUrl.searchParams.set('token', unsubscribeToken);
  const oneClickUnsubscribeUrl = new URL('/api/unsubscribe', origin);
  oneClickUnsubscribeUrl.searchParams.set('token', unsubscribeToken);
  const openUrl = new URL('/api/track/open', origin);
  openUrl.searchParams.set('token', trackingToken);
  const render = renderCampaignEmail(content, {
    contact,
    unsubscribeUrl: unsubscribeUrl.toString(),
    consentUrl: consentUrl.toString(),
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
    replyTo: sender.replyTo,
    unsubscribeUrl: oneClickUnsubscribeUrl.toString(),
  });
  const fromName = (smtpAccount?.fromName ?? sender.displayName).replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').trim();
  const fromEmail = smtpAccount?.fromEmail ?? sender.email;
  const message = new Message({
    from: `${fromName} <${fromEmail}>`,
    to,
    subject: render.subject,
    text: render.text,
    attachment: [{ data: render.html, alternative: true, contentType: 'text/html; charset=utf-8' }],
    ...headers,
    'Message-ID': `<${messageId}>`,
  });
  const client = new SMTPClient({
    host,
    port,
    user,
    password,
    ssl: port === 465,
    tls: port !== 465,
    timeout: 8_000,
    authentication: ['PLAIN', 'LOGIN'],
  });
  try {
    await client.sendAsync(message);
  } finally {
    client.close();
  }
  return { messageId, subject: render.subject };
}
