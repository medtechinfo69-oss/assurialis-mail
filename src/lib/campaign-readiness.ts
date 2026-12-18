import { SenderIdentity, SendingDomain } from '@prisma/client';
import { getPublicAppOrigin } from '@/lib/campaign-security';
import { campaignQueueConfigured } from '@/lib/campaign-queue';
import { isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';

export type CampaignSenderContext = SenderIdentity & { domain: SendingDomain };

export type CampaignReadinessCheck = {
  key: string;
  label: string;
  ready: boolean;
  required: boolean;
  detail: string;
};

export function campaignReadiness(sender: CampaignSenderContext | null, senderAccountReady = false, providerOverride?: string) {
  const provider = (providerOverride || process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase();
  const rawPort = Number(process.env.SMTP_PORT);
  const smtpCredentialsReady = senderAccountReady || Boolean(
    process.env.SMTP_HOST?.trim() && Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 &&
    process.env.SMTP_USER?.trim() && process.env.SMTP_PASSWORD,
  );
  let appOriginReady = false;
  try { getPublicAppOrigin(); appOriginReady = true; } catch { appOriginReady = false; }
  const qstashReady = campaignQueueConfigured();
  let domainReady = false;
  if (sender) {
    try {
      const recentCheck = sender.domain.lastCheckedAt && Date.now() - sender.domain.lastCheckedAt.getTime() <= 7 * 24 * 60 * 60 * 1000;
      domainReady = sender.domain.status === 'VERIFIED' && Boolean(recentCheck) && isDomainVerifiedForCurrentProvider(sender.domain, provider);
    } catch { domainReady = false; }
  }
  const senderReady = Boolean(sender && sender.status === 'VERIFIED' && sender.emailVerifiedAt);
  const configuredFrom = process.env.SMTP_FROM_EMAIL?.trim().toLowerCase() || '';
  const fromMatchesSender = senderAccountReady || Boolean(sender && configuredFrom && configuredFrom === sender.email.toLowerCase());
  const webhookConfigured = Boolean(process.env.MAIL_WEBHOOK_SECRET && process.env.MAIL_WEBHOOK_SECRET.length >= 32);
  const checks: CampaignReadinessCheck[] = [
    {
      key: 'provider', label: 'Fournisseur SMTP sélectionné', ready: provider === 'smtp', required: true,
      detail: provider === 'smtp' ? 'Les campagnes utilisent le SMTP générique choisi.' : 'Définissez MAIL_PROVIDER=smtp ; aucun repli vers SES n’est autorisé pour une campagne.',
    },
    {
      key: 'smtp', label: 'Identifiants SMTP', ready: smtpCredentialsReady, required: true,
      detail: smtpCredentialsReady ? 'Hôte, port et authentification SMTP détectés.' : 'SMTP_HOST, SMTP_PORT, SMTP_USER et SMTP_PASSWORD sont requis.',
    },
    {
      key: 'from', label: 'Adresse SMTP_FROM_EMAIL', ready: fromMatchesSender, required: true,
      detail: fromMatchesSender ? 'L’adresse From correspond à l’identité vérifiée sélectionnée.' : 'SMTP_FROM_EMAIL doit correspondre exactement à l’expéditeur vérifié sélectionné.',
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
      detail: senderReady ? `${sender!.email} a été confirmée.` : 'Choisissez une identité dont le statut est « Vérifiée ».',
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
