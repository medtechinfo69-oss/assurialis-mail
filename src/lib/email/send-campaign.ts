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
}: {
  sender: SenderIdentity;
  to: string;
  contact: TemplateContact;
  content: CampaignEmailContent;
  deliveryId: string;
  messageId: string;
}) {
  if ((process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase() !== 'smtp') {
    throw new Error('MAIL_PROVIDER doit valoir smtp pour les campagnes. Aucun envoi SES n’est effectué.');
  }
  const port = Number(process.env.SMTP_PORT);
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD;
  const configuredFrom = process.env.SMTP_FROM_EMAIL?.trim().toLowerCase();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !password) {
    throw new Error('La configuration SMTP est incomplète.');
  }
  if (!configuredFrom || configuredFrom !== sender.email.toLowerCase()) {
    throw new Error('SMTP_FROM_EMAIL doit correspondre à l’identité expéditeur vérifiée sélectionnée.');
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
    replyTo: sender.replyTo,
    unsubscribeUrl: oneClickUnsubscribeUrl.toString(),
  });
  const fromName = sender.displayName.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').trim();
  const message = new Message({
    from: `${fromName} <${sender.email}>`,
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
