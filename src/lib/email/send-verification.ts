import { Message, SMTPClient } from 'emailjs';
import { domainFromEmail } from '@/lib/domains';
import { getMailProvider } from '@/lib/domain-service';
import { sendSesEmail } from '@/lib/ses';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
}

export async function sendSenderVerificationEmail({
  to, displayName, domain, token,
}: { to: string; displayName: string; domain: string; token: string }) {
  const configuredAppUrl = process.env.APP_URL?.trim() || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '');
  if (!configuredAppUrl) throw new Error('APP_URL doit être configurée avant l’envoi des e-mails de confirmation.');
  const parsedAppUrl = new URL(configuredAppUrl);
  if (parsedAppUrl.username || parsedAppUrl.password || (process.env.NODE_ENV === 'production' && parsedAppUrl.protocol !== 'https:')) {
    throw new Error('APP_URL doit être une origine HTTPS valide en production.');
  }
  const appUrl = parsedAppUrl.origin;
  const confirmUrl = `${appUrl}/verify-sender?token=${encodeURIComponent(token)}`;
  const provider = getMailProvider();
  const configuredFrom = process.env.SENDER_VERIFICATION_FROM || (provider === 'smtp' ? process.env.SMTP_FROM_EMAIL : process.env.SES_FROM_EMAIL);
  const from = configuredFrom?.trim() || '';
  if (!from) throw new Error('Configurez une adresse SENDER_VERIFICATION_FROM (ou le From du fournisseur) que vous contrôlez.');
  if (domainFromEmail(from) !== domain) throw new Error(`L’adresse d’expédition de vérification doit appartenir à ${domain}.`);
  const safeName = escapeHtml(displayName || to);
  const safeTo = escapeHtml(to);
  const subject = 'Confirmez votre adresse expéditeur Assurialis';
  const text = `Bonjour ${displayName || to},\n\nConfirmez que vous contrôlez ${to} en ouvrant ce lien : ${confirmUrl}\n\nCe lien expire dans 24 heures. Si vous n’avez pas demandé cette vérification, ignorez ce message.`;
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:28px;background:#f5f7fa;font-family:Arial,sans-serif;color:#17263c"><table role="presentation" style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:28px"><tr><td><img src="${appUrl}/assurialis-logo.jpg" alt="Assurialis" width="190" style="display:block;height:auto;margin:0 auto 18px"><h1 style="font-size:22px;color:#0B2A5B">Confirmez votre adresse</h1><p>Bonjour ${safeName},</p><p>Confirmez que vous contrôlez l’adresse <strong>${safeTo}</strong> avant de l’utiliser comme expéditeur.</p><p style="margin:24px 0"><a href="${confirmUrl}" style="display:inline-block;padding:13px 20px;border-radius:8px;background:#0B2A5B;color:#fff;text-decoration:none;font-weight:bold">Confirmer mon adresse</a></p><p style="font-size:12px;color:#718097">Ce lien expire dans 24 heures. Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.</p><p style="font-size:11px;color:#9aa6b4;border-top:1px solid #e7edf4;padding-top:16px">Assurialis · L’assurance en toute confiance</p></td></tr></table></body></html>`;

  if (provider === 'smtp') {
    const port = Number(process.env.SMTP_PORT);
    if (!process.env.SMTP_HOST || !Number.isInteger(port) || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD) {
      throw new Error('Configurez les variables SMTP_HOST, SMTP_PORT, SMTP_USER et SMTP_PASSWORD.');
    }
    const client = new SMTPClient({
      host: process.env.SMTP_HOST,
      port,
      user: process.env.SMTP_USER,
      password: process.env.SMTP_PASSWORD,
      ssl: port === 465,
      tls: port !== 465,
      timeout: 8000,
      authentication: ['PLAIN', 'LOGIN'],
    });
    try {
      const message = new Message({
        from, to, subject, text,
        attachment: [{ data: html, alternative: true, contentType: 'text/html' }],
      });
      await client.sendAsync(message);
    } finally {
      client.close();
    }
    return;
  }
  await sendSesEmail({ from, to, subject, text, html });
}
