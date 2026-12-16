import { SenderIdentity, SendingDomain, SmtpAccount } from '@prisma/client';
import { getPublicAppOrigin } from '@/lib/campaign-security';
import { hasQStashConfigured } from '@/lib/campaign-queue';
import { isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';
import { getEnvSmtpTransport, isConsumerMailbox, isEmailAllowedByEnv } from '@/lib/email/smtp-accounts';

export type CampaignSenderContext = SenderIdentity & { domain: SendingDomain };
export type CampaignSmtpAccountContext = Pick<
  SmtpAccount,
  'id' | 'label' | 'host' | 'port' | 'fromEmail' | 'fromName' | 'replyTo' | 'dailyLimit' | 'isEnabled' | 'encryptedPassword'
>;

export type CampaignReadinessCheck = {
  key: string;
  label: string;
  ready: boolean;
  required: boolean;
  detail: string;
};

export function campaignReadiness(
  sender: CampaignSenderContext | null,
  smtpAccount: CampaignSmtpAccountContext | null = null,
  options: { enabledSmtpCount?: number } = {},
) {
  const provider = (process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase();
  const envTransport = getEnvSmtpTransport();
  const qstashReady = hasQStashConfigured();
  let appOriginReady = false;
  try { getPublicAppOrigin(); appOriginReady = true; } catch { appOriginReady = false; }
  const webhookConfigured = Boolean(process.env.MAIL_WEBHOOK_SECRET && process.env.MAIL_WEBHOOK_SECRET.length >= 32);

  // Mode 1: Specific SMTP account selected (no domain required!)
  if (smtpAccount) {
    const accountReady = Boolean(smtpAccount.isEnabled && smtpAccount.encryptedPassword && smtpAccount.fromEmail);
    const consumer = isConsumerMailbox(smtpAccount.host, smtpAccount.fromEmail);
    const checks: CampaignReadinessCheck[] = [
      {
        key: 'provider', label: 'Compte SMTP sélectionné', ready: true, required: true,
        detail: `Envoi direct via ${smtpAccount.host}:${smtpAccount.port}. Aucun domaine requis.`,
      },
      {
        key: 'smtp', label: 'Identifiants SMTP', ready: accountReady, required: true,
        detail: accountReady ? `Compte « ${smtpAccount.label} » actif et chiffré.` : 'Ce compte SMTP est désactivé ou incomplet.',
      },
      {
        key: 'from', label: 'Adresse d’expédition', ready: accountReady, required: true,
        detail: `From : ${smtpAccount.fromName} <${smtpAccount.fromEmail}> (plafond ${smtpAccount.dailyLimit}/j).`,
      },
      {
        key: 'origin', label: 'Origine publique HTTPS', ready: appOriginReady, required: true,
        detail: appOriginReady ? 'APP_URL est valide pour les liens et la désinscription.' : 'Configurez APP_URL avec l’origine HTTPS publique de l’application.',
      },
      {
        key: 'queue', label: 'Mode d’envoi', ready: true, required: false,
        detail: qstashReady
          ? 'File QStash signée active (idéale pour les gros volumes).'
          : 'Envoi direct immédiat actif (aucun QStash requis).',
      },
      {
        key: 'sender', label: 'Expéditeur prêt', ready: accountReady, required: true,
        detail: `${smtpAccount.fromEmail} est prêt à envoyer.`,
      },
      {
        key: 'domain', label: consumer ? 'Conseil boîte personnelle' : 'Capacité multi-comptes', ready: true, required: false,
        detail: consumer
          ? `Boîte personnelle (${smtpAccount.dailyLimit}/j). Ajoutez d’autres comptes Gmail/Outlook/Mailjet ou Amazon SES dans Comptes d’envoi pour augmenter votre volume.`
          : 'Ajoutez plusieurs comptes SMTP pour répartir vos envois automatiquement.',
      },
      {
        key: 'webhook', label: 'Secret de webhook (optionnel)', ready: webhookConfigured, required: false,
        detail: webhookConfigured ? 'Suivi des rebonds/plaintes actif.' : 'Optionnel : ajoutez MAIL_WEBHOOK_SECRET pour des webhooks automatiques.',
      },
    ];
    return {
      provider: 'smtp',
      ready: checks.filter((check) => check.required).every((check) => check.ready),
      webhookConfigured,
      directMode: !qstashReady,
      checks,
    };
  }

  // Mode 2: Auto-rotation across all enabled SMTP accounts (or default server Gmail SMTP) — NO domain required!
  if (!sender) {
    const enabledDbCount = options.enabledSmtpCount ?? 0;
    const hasAnySmtp = enabledDbCount > 0 || Boolean(envTransport);
    const checks: CampaignReadinessCheck[] = [
      {
        key: 'provider', label: 'Mode multi-expéditeurs SMTP', ready: hasAnySmtp, required: true,
        detail: enabledDbCount > 0
          ? `Rotation automatique active sur ${enabledDbCount} compte(s) SMTP${envTransport ? ' + compte principal serveur' : ''}. Aucun domaine requis.`
          : envTransport
            ? `Envoi direct via le compte principal ${envTransport.fromEmail} (${envTransport.host}). Aucun domaine requis.`
            : 'Ajoutez au moins un compte e-mail (Gmail, Outlook, Yahoo, Mailjet, Amazon SES) dans Comptes d’envoi.',
      },
      {
        key: 'smtp', label: 'Comptes SMTP actifs', ready: hasAnySmtp, required: true,
        detail: hasAnySmtp ? 'Au moins un compte e-mail est prêt à envoyer.' : 'Aucun compte SMTP actif détecté.',
      },
      {
        key: 'origin', label: 'Origine publique HTTPS', ready: appOriginReady, required: true,
        detail: appOriginReady ? 'APP_URL est valide pour les liens de suivi et de désinscription.' : 'Configurez APP_URL avec l’origine HTTPS publique de l’application.',
      },
      {
        key: 'queue', label: 'Mode d’envoi', ready: true, required: false,
        detail: qstashReady
          ? 'File QStash signée active.'
          : 'Envoi direct immédiat actif (aucun QStash requis).',
      },
      {
        key: 'webhook', label: 'Secret de webhook (optionnel)', ready: webhookConfigured, required: false,
        detail: webhookConfigured ? 'Suivi des rebonds/plaintes actif.' : 'Optionnel : ajoutez MAIL_WEBHOOK_SECRET pour recevoir les rebonds signés.',
      },
    ];
    return {
      provider: 'smtp',
      ready: checks.filter((check) => check.required).every((check) => check.ready),
      webhookConfigured,
      directMode: !qstashReady,
      checks,
    };
  }

  // Mode 3: Legacy SenderIdentity fallback
  let domainReady = false;
  try {
    const recentCheck = sender.domain.lastCheckedAt && Date.now() - sender.domain.lastCheckedAt.getTime() <= 7 * 24 * 60 * 60 * 1000;
    domainReady = sender.domain.status === 'VERIFIED' && Boolean(recentCheck) && isDomainVerifiedForCurrentProvider(sender.domain);
  } catch { domainReady = false; }
  const senderReady = Boolean(sender.status === 'VERIFIED' && sender.emailVerifiedAt);
  const fromMatchesSender = isEmailAllowedByEnv(sender.email);
  const checks: CampaignReadinessCheck[] = [
    { key: 'provider', label: 'Fournisseur SMTP sélectionné', ready: provider === 'smtp', required: true, detail: 'Envoi via le serveur SMTP configuré.' },
    { key: 'smtp', label: 'Identifiants SMTP', ready: Boolean(envTransport), required: true, detail: envTransport ? 'SMTP serveur prêt.' : 'Ajoutez un compte dans Comptes d’envoi.' },
    { key: 'from', label: 'Adresse autorisée', ready: fromMatchesSender, required: true, detail: fromMatchesSender ? 'Adresse autorisée.' : 'Choisissez un compte SMTP dans Comptes d’envoi.' },
    { key: 'origin', label: 'Origine publique HTTPS', ready: appOriginReady, required: true, detail: appOriginReady ? 'APP_URL valide.' : 'Configurez APP_URL.' },
    { key: 'sender', label: 'Identité expéditeur confirmée', ready: senderReady, required: true, detail: senderReady ? `${sender.email} confirmée.` : 'Choisissez un compte SMTP.' },
    { key: 'domain', label: 'Domaine vérifié', ready: domainReady, required: true, detail: domainReady ? `${sender.domain.domain} vérifié.` : 'Utilisez plutôt la rotation automatique SMTP (sans domaine requis).' },
    { key: 'queue', label: 'Mode d’envoi', ready: true, required: false, detail: qstashReady ? 'File QStash active.' : 'Envoi direct immédiat actif.' },
    { key: 'webhook', label: 'Secret de webhook (optionnel)', ready: webhookConfigured, required: false, detail: webhookConfigured ? 'Actif.' : 'Optionnel.' },
  ];
  return {
    provider,
    ready: checks.filter((check) => check.required).every((check) => check.ready),
    webhookConfigured,
    directMode: !qstashReady,
    checks,
  };
}
