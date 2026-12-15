import { SenderIdentity, SendingDomain, SmtpAccount } from '@prisma/client';
import { getPublicAppOrigin } from '@/lib/campaign-security';
import { campaignQueueConfigured } from '@/lib/campaign-queue';
import { isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';
import { isConsumerMailbox, isEmailAllowedByEnv } from '@/lib/email/smtp-accounts';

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
) {
  const provider = (process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase();
  const rawPort = Number(process.env.SMTP_PORT);
  const envSmtpCredentialsReady = Boolean(
    process.env.SMTP_HOST?.trim() && Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 &&
    process.env.SMTP_USER?.trim() && process.env.SMTP_PASSWORD,
  );
  let appOriginReady = false;
  try { getPublicAppOrigin(); appOriginReady = true; } catch { appOriginReady = false; }
  const qstashReady = campaignQueueConfigured();
  const webhookConfigured = Boolean(process.env.MAIL_WEBHOOK_SECRET && process.env.MAIL_WEBHOOK_SECRET.length >= 32);

  if (smtpAccount) {
    const accountReady = Boolean(smtpAccount.isEnabled && smtpAccount.encryptedPassword && smtpAccount.fromEmail);
    const consumer = isConsumerMailbox(smtpAccount.host, smtpAccount.fromEmail);
    const checks: CampaignReadinessCheck[] = [
      {
        key: 'provider', label: 'Compte SMTP direct sélectionné', ready: true, required: true,
        detail: `Envoi via ${smtpAccount.host}:${smtpAccount.port}.`,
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
        detail: appOriginReady ? 'APP_URL est une origine valide.' : 'Configurez APP_URL avec l’origine HTTPS publique de l’application.',
      },
      {
        key: 'queue', label: 'File QStash signée', ready: qstashReady, required: true,
        detail: qstashReady
          ? (process.env.NODE_ENV === 'development' && !process.env.QSTASH_TOKEN ? 'Le dispatch HTTP local est actif pour le développement uniquement.' : 'Publication et clés de signature QStash configurées.')
          : 'QSTASH_TOKEN et les deux clés de signature QStash sont requis en production.',
      },
      {
        key: 'sender', label: 'Identité expéditeur active', ready: accountReady, required: true,
        detail: `${smtpAccount.fromEmail} est prêt à envoyer.`,
      },
      {
        key: 'domain', label: consumer ? 'Délivrabilité boîte personnelle' : 'Domaine SMTP', ready: true, required: false,
        detail: consumer
          ? 'Boîte personnelle détectée (ex. Gmail) : idéal pour tester ou envoyer < 400 e-mails/j. Privilégiez un domaine personnalisé pour vos gros volumes.'
          : 'Vérifiez vos DNS SPF/DKIM/DMARC sur votre domaine pour maximiser l’arrivée en boîte de réception.',
      },
      {
        key: 'webhook', label: 'Secret de webhook de délivrabilité', ready: webhookConfigured, required: false,
        detail: webhookConfigured ? 'Le point d’entrée SMTP peut vérifier les événements signés.' : 'Recommandé : définissez MAIL_WEBHOOK_SECRET pour recevoir les rebonds et plaintes signés.',
      },
    ];
    return {
      provider: 'smtp',
      ready: checks.filter((check) => check.required).every((check) => check.ready),
      webhookConfigured,
      checks,
    };
  }

  let domainReady = false;
  if (sender) {
    try {
      const recentCheck = sender.domain.lastCheckedAt && Date.now() - sender.domain.lastCheckedAt.getTime() <= 7 * 24 * 60 * 60 * 1000;
      domainReady = sender.domain.status === 'VERIFIED' && Boolean(recentCheck) && isDomainVerifiedForCurrentProvider(sender.domain);
    } catch { domainReady = false; }
  }
  const senderReady = Boolean(sender && sender.status === 'VERIFIED' && sender.emailVerifiedAt);
  const fromMatchesSender = Boolean(sender && isEmailAllowedByEnv(sender.email));
  const checks: CampaignReadinessCheck[] = [
    {
      key: 'provider', label: 'Fournisseur SMTP sélectionné', ready: provider === 'smtp', required: true,
      detail: provider === 'smtp' ? 'Les campagnes utilisent le SMTP générique choisi.' : 'Définissez MAIL_PROVIDER=smtp ; aucun repli vers SES n’est autorisé pour une campagne.',
    },
    {
      key: 'smtp', label: 'Identifiants SMTP', ready: envSmtpCredentialsReady, required: true,
      detail: envSmtpCredentialsReady ? 'Hôte, port et authentification SMTP détectés.' : 'SMTP_HOST, SMTP_PORT, SMTP_USER et SMTP_PASSWORD sont requis.',
    },
    {
      key: 'from', label: 'Adresse autorisée (SMTP_FROM_EMAIL / SMTP_ALLOWED_FROM)', ready: fromMatchesSender, required: true,
      detail: fromMatchesSender
        ? 'L’adresse From est autorisée pour l’envoi SMTP.'
        : 'Ajoutez l’adresse à SMTP_FROM_EMAIL ou SMTP_ALLOWED_FROM, ou sélectionnez un compte SMTP direct depuis Paramètres.',
    },
    {
      key: 'origin', label: 'Origine publique HTTPS', ready: appOriginReady, required: true,
      detail: appOriginReady ? 'APP_URL est une origine valide.' : 'Configurez APP_URL avec l’origine HTTPS publique de l’application.',
    },
    {
      key: 'queue', label: 'File QStash signée', ready: qstashReady, required: true,
      detail: qstashReady
        ? (process.env.NODE_ENV === 'development' && !process.env.QSTASH_TOKEN ? 'Le dispatch HTTP local est actif pour le développement uniquement.' : 'Publication et clés de signature QStash configurées.')
        : 'QSTASH_TOKEN et les deux clés de signature QStash sont requis en production.',
    },
    {
      key: 'sender', label: 'Identité expéditeur confirmée', ready: senderReady, required: true,
      detail: senderReady ? `${sender!.email} a été confirmée.` : 'Choisissez une identité vérifiée ou un compte SMTP direct.',
    },
    {
      key: 'domain', label: 'Domaine d’envoi vérifié', ready: domainReady, required: true,
      detail: domainReady ? `${sender!.domain.domain} est vérifié avec le fournisseur SMTP actif.` : 'Le domaine doit être vérifié avec MAIL_PROVIDER=smtp et ses contrôles DNS à jour (moins de 7 jours).',
    },
    {
      key: 'webhook', label: 'Secret de webhook de délivrabilité', ready: webhookConfigured, required: false,
      detail: webhookConfigured ? 'Le point d’entrée SMTP peut vérifier les événements signés.' : 'Recommandé : définissez MAIL_WEBHOOK_SECRET pour recevoir les rebonds et plaintes signés.',
    },
  ];
  return {
    provider,
    ready: checks.filter((check) => check.required).every((check) => check.ready),
    webhookConfigured,
    checks,
  };
}
