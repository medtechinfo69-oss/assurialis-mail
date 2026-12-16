import { Message, SMTPClient } from 'emailjs';
import { z } from 'zod';

export type SmtpPresetKey =
  | 'gmail'
  | 'outlook'
  | 'yahoo'
  | 'workspace'
  | 'mailjet'
  | 'mailtrap'
  | 'zeptomail'
  | 'ses'
  | 'sendgrid'
  | 'mailgun'
  | 'elastic'
  | 'smtp2go'
  | 'scaleway'
  | 'selfhosted'
  | 'resend'
  | 'mailchimp'
  | 'postmark'
  | 'ovh'
  | 'custom';

export type SmtpPreset = {
  key: SmtpPresetKey;
  label: string;
  host: string;
  port: 465 | 587 | 2525;
  dailyLimit: number;
  note: string;
  isConsumer: boolean;
  defaultUsername?: string;
  badge?: string;
  category?: 'free' | 'volume' | 'all';
};

export const SMTP_PRESETS: SmtpPreset[] = [
  {
    key: 'ses',
    label: 'Amazon SES (50k+/j)',
    host: 'email-smtp.eu-west-1.amazonaws.com',
    port: 587,
    dailyLimit: 50000,
    note: 'Le moins cher pour 50 000+ e-mails/jour : $0,10–$0,16 / 1 000 e-mails (~$150/mois pour 1,5 M). IP dédiée dès $24,95/mois (sandbox initial 200/j à lever dans AWS).',
    isConsumer: false,
    badge: '50K+/J · TOP PRIX',
    category: 'volume',
  },
  {
    key: 'sendgrid',
    label: 'SendGrid / Twilio (50k+/j)',
    host: 'smtp.sendgrid.net',
    port: 587,
    dailyLimit: 50000,
    defaultUsername: 'apikey',
    note: 'Identifiant SMTP littéral : apikey. Essai 60 j (100/j). Essentials $19,95 (50k/m) / $34,95 (100k/m). Pro dès $89,95 (IP dédiée) jusqu’à 1,5 M/m ($799/m).',
    isConsumer: false,
    badge: '50K+/J',
    category: 'volume',
  },
  {
    key: 'mailgun',
    label: 'Mailgun EU (50k+/j)',
    host: 'smtp.eu.mailgun.org',
    port: 587,
    dailyLimit: 50000,
    note: 'Hébergement UE (idéal RGPD). Gratuit : 100/j. Foundation $35/m (50k/m), Scale $90/m (100k/m + pool d’IP dédiées).',
    isConsumer: false,
    badge: '50K+/J · UE',
    category: 'volume',
  },
  {
    key: 'elastic',
    label: 'Elastic Email (50k+/j)',
    host: 'smtp.elasticemail.com',
    port: 2525,
    dailyLimit: 50000,
    note: 'Gratuit : 100/j (3 000/m). API Starter $19/m pour 50k/m (jusqu’à 10 M/m sur paliers supérieurs). Ports 2525/587/465.',
    isConsumer: false,
    badge: '50K+/J · ÉCO',
    category: 'volume',
  },
  {
    key: 'smtp2go',
    label: 'SMTP2GO (haut volume)',
    host: 'mail.smtp2go.com',
    port: 587,
    dailyLimit: 50000,
    note: 'Gratuit : 1 000/m (200/j). Starter $10/m (10k/m). Pro $75/m (100k/m avec IP dédiée incluse — la plus accessible).',
    isConsumer: false,
    badge: 'IP DÉDIÉE INCL.',
    category: 'volume',
  },
  {
    key: 'mailjet',
    label: 'Mailjet SMTP (6 000/m gratuit)',
    host: 'in-v3.mailjet.com',
    port: 587,
    dailyLimit: 200,
    note: 'Meilleur quota gratuit mensuel permanent : 6 000 e-mails/mois (200/j, 1 000 contacts, hébergement UE/RGPD). Logo Mailjet sur le plan gratuit.',
    isConsumer: false,
    badge: '6K/M GRATUIT',
    category: 'free',
  },
  {
    key: 'mailtrap',
    label: 'Mailtrap SMTP (4 000/m gratuit)',
    host: 'live.smtp.mailtrap.io',
    port: 587,
    dailyLimit: 150,
    note: 'Gratuit permanent : 4 000 e-mails/mois (150/j, 1 domaine). Idéal pour envois propres et statistiques de délivrabilité.',
    isConsumer: false,
    badge: '4K/M GRATUIT',
    category: 'free',
  },
  {
    key: 'zeptomail',
    label: 'Zoho ZeptoMail (UE)',
    host: 'smtp.zeptomail.eu',
    port: 587,
    dailyLimit: 10000,
    note: '1er crédit de 10 000 e-mails offert (valable 1 mois), puis $2,50 / 10 000 e-mails (transactionnel uniquement — marketing interdit).',
    isConsumer: false,
    badge: '10K OFFERTS',
    category: 'free',
  },
  {
    key: 'scaleway',
    label: 'Scaleway TEM (France / UE)',
    host: 'smtp.tem.scw.cloud',
    port: 587,
    dailyLimit: 50000,
    note: 'Cloud français souverain (RGPD). 300/mois gratuits puis €0,25 / 1 000 e-mails (transactionnel uniquement — marketing interdit).',
    isConsumer: false,
    badge: 'FR · €0,25/1K',
    category: 'volume',
  },
  {
    key: 'selfhosted',
    label: 'Serveur VPS Postal / Postfix',
    host: '',
    port: 587,
    dailyLimit: 50000,
    note: 'Option la moins chère pour 50k+/j : VPS OVHcloud (port 25 ouvert dès ~$4,54–$8,50/m) ou Contabo/Hetzner + Postal/Mailcow gratuit. Nécessite PTR/SPF/DKIM/DMARC + warm-up 2 à 4 semaines.',
    isConsumer: false,
    badge: 'VPS ~5€/M',
    category: 'volume',
  },
  {
    key: 'resend',
    label: 'Resend SMTP',
    host: 'smtp.resend.com',
    port: 465,
    dailyLimit: 10000,
    defaultUsername: 'resend',
    note: 'Identifiant SMTP littéral : resend (mot de passe = clé API). Gratuit : 100/j (3 000/m). Pro $20/m (50k), Scale $90/m (100k).',
    isConsumer: false,
    badge: '100/J GRATUIT',
    category: 'free',
  },
  {
    key: 'mailchimp',
    label: 'Mailchimp / Mandrill',
    host: 'smtp.mandrillapp.com',
    port: 587,
    dailyLimit: 25000,
    note: 'Attention : Mailchimp Free = 250 contacts & 500 e-mails/mois max (250/j). Le relais SMTP Mandrill est payant ($20 / 25k e-mails + plan Standard/Premium ; 500 tests gratuits).',
    isConsumer: false,
    badge: 'PAYANT · $20/25K',
    category: 'volume',
  },
  {
    key: 'postmark',
    label: 'Postmark SMTP',
    host: 'smtp.postmarkapp.com',
    port: 587,
    dailyLimit: 15000,
    note: 'Excellente délivrabilité transactionnelle. Basic $15/m (10k/m). IP dédiée dès $50/m sur gros volume (300k+/m).',
    isConsumer: false,
    badge: 'PRO',
    category: 'volume',
  },
  {
    key: 'gmail',
    label: 'Gmail (sans domaine)',
    host: 'smtp.gmail.com',
    port: 465,
    dailyLimit: 400,
    note: 'Aucun domaine requis. Activez la validation en 2 étapes sur Google puis créez un Mot de passe d’application (16 caractères).',
    isConsumer: true,
    badge: '400/J',
    category: 'free',
  },
  {
    key: 'outlook',
    label: 'Outlook / Hotmail',
    host: 'smtp-mail.outlook.com',
    port: 587,
    dailyLimit: 300,
    note: 'Aucun domaine requis. Compatible @outlook.com, @outlook.fr, @hotmail.com, @hotmail.fr, @live.fr.',
    isConsumer: true,
    badge: '300/J',
    category: 'free',
  },
  {
    key: 'yahoo',
    label: 'Yahoo Mail',
    host: 'smtp.mail.yahoo.com',
    port: 465,
    dailyLimit: 300,
    note: 'Aucun domaine requis. Générez un mot de passe d’application dans Sécurité du compte Yahoo.',
    isConsumer: true,
    badge: '300/J',
    category: 'free',
  },
  {
    key: 'workspace',
    label: 'Google Workspace',
    host: 'smtp.gmail.com',
    port: 465,
    dailyLimit: 1500,
    note: 'Compte Google pro avec mot de passe d’application (16 caractères).',
    isConsumer: false,
    badge: '1 500/J',
    category: 'free',
  },
  {
    key: 'ovh',
    label: 'OVH / Zimbra',
    host: 'ssl0.ovh.net',
    port: 465,
    dailyLimit: 500,
    note: 'Boîte e-mail hébergée OVH.',
    isConsumer: false,
    badge: '500/J',
    category: 'free',
  },
  {
    key: 'custom',
    label: 'Autre serveur SMTP',
    host: '',
    port: 587,
    dailyLimit: 50000,
    note: 'Tout relais SMTP personnel ou d’entreprise (Zoho ZeptoMail, SparkPost, Scaleway TEM, serveur dédié Postfix).',
    isConsumer: false,
    badge: 'LIBRE',
    category: 'all',
  },
];

const PRIVATE_HOST_RE = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.|\[?::1\]?|.*\.local$|.*\.internal$)/i;
const HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export function isSafeSmtpHost(raw: string): boolean {
  const host = raw.trim().toLowerCase();
  if (!host || host.includes('://') || /[\s/\\:?#@\u0000-\u001f\u007f]/.test(host)) return false;
  if (PRIVATE_HOST_RE.test(host)) return false;
  return HOSTNAME_RE.test(host);
}

export function isConsumerMailbox(host: string, email: string): boolean {
  const domain = email.trim().toLowerCase().split('@')[1] ?? '';
  if (['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.fr', 'hotmail.com', 'hotmail.fr', 'outlook.com', 'outlook.fr', 'live.fr', 'orange.fr', 'wanadoo.fr'].includes(domain)) {
    return true;
  }
  return host.trim().toLowerCase() === 'smtp.gmail.com' && domain === 'gmail.com';
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').trim();
}

export function parseAllowedFromEmails(): string[] {
  const list = new Set<string>();
  const primary = process.env.SMTP_FROM_EMAIL?.trim().toLowerCase();
  if (primary) list.add(primary);
  const extra = process.env.SMTP_ALLOWED_FROM?.trim() ?? '';
  for (const part of extra.split(/[,;\s]+/)) {
    const email = part.trim().toLowerCase();
    if (email && email.includes('@')) list.add(email);
  }
  return Array.from(list);
}

export function isEmailAllowedByEnv(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return parseAllowedFromEmails().includes(normalized);
}

const SMTP_PRESET_ENUM = z.enum([
  'gmail',
  'outlook',
  'yahoo',
  'workspace',
  'mailjet',
  'mailtrap',
  'zeptomail',
  'ses',
  'sendgrid',
  'mailgun',
  'elastic',
  'smtp2go',
  'scaleway',
  'selfhosted',
  'resend',
  'mailchimp',
  'postmark',
  'ovh',
  'custom',
]);

export const smtpAccountCreateSchema = z.object({
  label: z.string().trim().min(2, 'Nom requis (min. 2 caractères).').max(100),
  providerPreset: SMTP_PRESET_ENUM.default('custom'),
  host: z.string().trim().toLowerCase().refine(isSafeSmtpHost, 'Nom d’hôte SMTP invalide ou non autorisé.'),
  port: z.coerce.number().int().refine((p) => [465, 587, 2525, 25].includes(p), 'Port SMTP autorisé : 465, 587, 2525 ou 25.'),
  username: z.string().trim().min(1, 'Identifiant SMTP requis.').max(320),
  password: z.string().min(4, 'Mot de passe ou mot de passe d’application requis.').max(512),
  fromEmail: z.string().trim().toLowerCase().email('Adresse expéditeur invalide.').max(320),
  fromName: z.string().trim().min(1, 'Nom d’affichage requis.').max(120),
  replyTo: z.string().trim().toLowerCase().email('Adresse de réponse invalide.').max(320).optional().or(z.literal('')),
  dailyLimit: z.coerce.number().int().min(1).max(500_000).default(400),
  isDefault: z.boolean().optional().default(false),
  isEnabled: z.boolean().optional().default(true),
});

export const smtpAccountUpdateSchema = z.object({
  label: z.string().trim().min(2).max(100).optional(),
  providerPreset: SMTP_PRESET_ENUM.optional(),
  host: z.string().trim().toLowerCase().refine(isSafeSmtpHost, 'Nom d’hôte SMTP invalide ou non autorisé.').optional(),
  port: z.coerce.number().int().refine((p) => [465, 587, 2525, 25].includes(p), 'Port SMTP autorisé : 465, 587, 2525 ou 25.').optional(),
  username: z.string().trim().min(1).max(320).optional(),
  password: z.string().max(512).optional(),
  fromEmail: z.string().trim().toLowerCase().email().max(320).optional(),
  fromName: z.string().trim().min(1).max(120).optional(),
  replyTo: z.string().trim().toLowerCase().email().max(320).optional().or(z.literal('')),
  dailyLimit: z.coerce.number().int().min(1).max(500_000).optional(),
  isDefault: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
});

export type SafeSmtpAccount = {
  id: string;
  label: string;
  providerPreset: string;
  host: string;
  port: number;
  username: string;
  fromEmail: string;
  fromName: string;
  replyTo: string | null;
  dailyLimit: number;
  isDefault: boolean;
  isEnabled: boolean;
  isConsumer: boolean;
  hasPassword: boolean;
  lastTestedAt: string | null;
  lastTestError: string | null;
  createdAt: string;
  updatedAt: string;
};

export function toSafeSmtpAccount(account: {
  id: string;
  label: string;
  providerPreset: string;
  host: string;
  port: number;
  username: string;
  encryptedPassword: string;
  fromEmail: string;
  fromName: string;
  replyTo: string | null;
  dailyLimit: number;
  isDefault: boolean;
  isEnabled: boolean;
  lastTestedAt: Date | null;
  lastTestError: string | null;
  createdAt: Date;
  updatedAt: Date;
}): SafeSmtpAccount {
  return {
    id: account.id,
    label: account.label,
    providerPreset: account.providerPreset,
    host: account.host,
    port: account.port,
    username: account.username,
    fromEmail: account.fromEmail,
    fromName: account.fromName,
    replyTo: account.replyTo,
    dailyLimit: account.dailyLimit,
    isDefault: account.isDefault,
    isEnabled: account.isEnabled,
    isConsumer: isConsumerMailbox(account.host, account.fromEmail),
    hasPassword: Boolean(account.encryptedPassword),
    lastTestedAt: account.lastTestedAt ? account.lastTestedAt.toISOString() : null,
    lastTestError: account.lastTestError,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}

export function getEnvSmtpStatus() {
  const provider = (process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase();
  const host = process.env.SMTP_HOST?.trim() || null;
  const port = Number(process.env.SMTP_PORT) || null;
  const user = process.env.SMTP_USER?.trim() || null;
  const fromEmail = process.env.SMTP_FROM_EMAIL?.trim().toLowerCase() || null;
  const passwordSet = Boolean(process.env.SMTP_PASSWORD);
  const allowedFrom = parseAllowedFromEmails();
  const appUrl = process.env.APP_URL?.trim() || null;
  const qstashConfigured = Boolean(
    process.env.QSTASH_TOKEN?.trim() &&
    process.env.QSTASH_CURRENT_SIGNING_KEY?.trim() &&
    process.env.QSTASH_NEXT_SIGNING_KEY?.trim(),
  );
  const webhookConfigured = Boolean(process.env.MAIL_WEBHOOK_SECRET && process.env.MAIL_WEBHOOK_SECRET.length >= 32);
  const storageMode = process.env.BLOB_READ_WRITE_TOKEN?.trim() ? 'vercel-blob' : 'postgres-encrypted';
  const blobConfigured = true;

  return {
    provider,
    host,
    port,
    user,
    fromEmail,
    allowedFrom,
    passwordSet,
    smtpReady: Boolean(provider === 'smtp' && host && port && user && passwordSet && fromEmail),
    isConsumer: Boolean(host && fromEmail && isConsumerMailbox(host, fromEmail)),
    appUrl,
    appUrlReady: Boolean(appUrl && appUrl.startsWith('https://')),
    qstashConfigured,
    webhookConfigured,
    blobConfigured,
    storageMode,
    spfInclude: process.env.SMTP_SPF_INCLUDE?.trim() || null,
  };
}

export function formatSmtpError(error: unknown): string {
  const record = error && typeof error === 'object' ? error as { code?: unknown; responseCode?: unknown; message?: unknown } : {};
  const msg = typeof record.message === 'string' ? record.message : '';
  if (/535|Username and Password not accepted|BadCredentials/i.test(msg)) {
    return 'Authentification refusée (535). Vérifiez l’adresse e-mail et le mot de passe d’application (16 caractères sans espaces).';
  }
  if (/EAUTH|authentication/i.test(msg) || (typeof record.code === 'string' && /AUTH/i.test(record.code))) {
    return 'Échec d’authentification SMTP. Vérifiez l’identifiant et le mot de passe.';
  }
  if (/ETIMEDOUT|timeout|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
    return 'Connexion au serveur SMTP impossible. Vérifiez l’hôte et le port (465 ou 587).';
  }
  if (typeof record.responseCode === 'number') {
    return `Le serveur SMTP a refusé l’opération (code ${record.responseCode}).`;
  }
  return msg ? msg.slice(0, 260) : 'Erreur SMTP inconnue.';
}

export async function sendTestSmtpEmail({
  host,
  port,
  username,
  password,
  fromEmail,
  fromName,
  replyTo,
  to,
}: {
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo?: string | null;
  to: string;
}) {
  if (!isSafeSmtpHost(host)) throw new Error('Nom d’hôte SMTP non autorisé.');
  const safeName = sanitizeHeaderValue(fromName || 'Assurialis');
  const subject = 'Test SMTP réussi · Assurialis Mail';
  const nowLabel = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(new Date());
  const text = [
    'Bonjour,',
    '',
    `Cet e-mail confirme que votre compte SMTP (${fromEmail} via ${host}:${port}) fonctionne depuis Assurialis Mail.`,
    `Date du test : ${nowLabel} UTC`,
    '',
    'Assurialis · L’assurance en toute confiance',
  ].join('\n');
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:28px;background:#f4f7fb;font-family:Arial,sans-serif;color:#17263c"><table role="presentation" style="max-width:560px;margin:auto;background:#ffffff;border-radius:14px;padding:30px;border:1px solid #e4ebf2"><tr><td><div style="font-size:13px;font-weight:700;letter-spacing:.12em;color:#0FA3B1;margin-bottom:8px">ASSURIALIS MAIL · TEST SMTP</div><h1 style="font-size:21px;color:#0B2A5B;margin:0 0 12px">Connexion vérifiée avec succès</h1><p style="font-size:14px;line-height:1.6;margin:0 0 14px">Votre expéditeur <strong>${escapeHtml(fromEmail)}</strong> (${escapeHtml(host)}:${port}) peut désormais envoyer des e-mails depuis votre espace privé Assurialis.</p><p style="font-size:12px;color:#6c7d93;margin:0 0 18px">Horodatage du test : ${escapeHtml(nowLabel)} UTC</p><p style="font-size:11px;color:#8e9cae;border-top:1px solid #edf1f6;padding-top:14px;margin:0">Assurialis · L’assurance en toute confiance</p></td></tr></table></body></html>`;

  const client = new SMTPClient({
    host,
    port,
    user: username,
    password,
    ssl: port === 465,
    tls: port !== 465,
    timeout: 10_000,
    authentication: ['PLAIN', 'LOGIN'],
  });
  const message = new Message({
    from: `${safeName} <${fromEmail}>`,
    to,
    subject,
    text,
    attachment: [{ data: html, alternative: true, contentType: 'text/html; charset=utf-8' }],
    ...(replyTo ? { 'Reply-To': replyTo } : {}),
  });
  try {
    await client.sendAsync(message);
  } finally {
    client.close();
  }
}

export function getEnvSmtpTransport() {
  const provider = (process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase();
  const host = process.env.SMTP_HOST?.trim() ?? '';
  const port = Number(process.env.SMTP_PORT);
  const username = process.env.SMTP_USER?.trim() ?? '';
  const password = process.env.SMTP_PASSWORD ?? '';
  const fromEmail = process.env.SMTP_FROM_EMAIL?.trim().toLowerCase() ?? '';
  if (provider !== 'smtp' || !host || !Number.isInteger(port) || port < 1 || port > 65535 || !username || !password || !fromEmail) {
    return null;
  }
  return { host, port, username, password, fromEmail, fromName: 'Assurialis', replyTo: fromEmail };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] ?? ch));
}

export async function sendQuickSmtpEmail({
  host,
  port,
  username,
  password,
  fromEmail,
  fromName,
  replyTo,
  to,
  subject,
  bodyText,
}: {
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo?: string | null;
  to: string;
  subject: string;
  bodyText: string;
}) {
  if (!isSafeSmtpHost(host)) throw new Error('Nom d’hôte SMTP non autorisé.');
  const safeName = sanitizeHeaderValue(fromName || 'Assurialis');
  const safeSubject = sanitizeHeaderValue(subject);
  const safeBody = bodyText.trim();
  const paragraphs = safeBody
    .split(/\n{2,}/)
    .map((block) => `<p style="font-size:15px;line-height:1.65;margin:0 0 14px;color:#17263c">${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('');
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:24px;background:#f4f7fb;font-family:Arial,sans-serif;color:#17263c"><table role="presentation" style="max-width:600px;margin:auto;background:#ffffff;border-radius:14px;padding:30px;border:1px solid #e1e9f2;border-top:4px solid #0B2A5B"><tr><td><div style="font-size:12px;font-weight:700;letter-spacing:.12em;color:#0FA3B1;margin-bottom:14px">ASSURIALIS</div>${paragraphs}<p style="font-size:12px;color:#6c7d93;border-top:1px solid #edf1f6;padding-top:14px;margin:18px 0 0">${escapeHtml(safeName)} · L’assurance en toute confiance</p></td></tr></table></body></html>`;

  const client = new SMTPClient({
    host,
    port,
    user: username,
    password,
    ssl: port === 465,
    tls: port !== 465,
    timeout: 12_000,
    authentication: ['PLAIN', 'LOGIN'],
  });
  const message = new Message({
    from: `${safeName} <${fromEmail}>`,
    to,
    subject: safeSubject,
    text: safeBody,
    attachment: [{ data: html, alternative: true, contentType: 'text/html; charset=utf-8' }],
    ...(replyTo ? { 'Reply-To': replyTo } : {}),
  });
  try {
    await client.sendAsync(message);
  } finally {
    client.close();
  }
}
