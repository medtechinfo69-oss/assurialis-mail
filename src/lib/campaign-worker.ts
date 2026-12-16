import { randomUUID } from 'node:crypto';
import { CampaignJob, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { campaignAudienceSnapshotSchema, campaignAudienceWhere } from '@/lib/campaign-audience';
import { campaignReadiness } from '@/lib/campaign-readiness';
import { dispatchPendingCampaignJobs, hasQStashConfigured } from '@/lib/campaign-queue';
import { deriveCampaignToken, getPublicAppOrigin, sha256Hex } from '@/lib/campaign-security';
import { isDisposableEmail, isValidEmail, normalizeEmail } from '@/lib/contacts';
import { emailTemplateBlockSchema } from '@/lib/email/template-validation';
import { sendSmtpCampaignEmail, type CampaignSmtpTransport } from '@/lib/email/send-campaign';
import { getEnvSmtpTransport } from '@/lib/email/smtp-accounts';
import { resolveVpnProxyForAccount } from '@/lib/network/vpn-store';
import { decryptSecret } from '@/lib/security';
import { getWarmupLimits } from '@/lib/deliverability/warmup';
import type { EmailTemplateBlock } from '@/lib/email/templates';

const PREPARE_BATCH_SIZE = 500;
const SEND_BATCH_SIZE = 5;
const JOB_LEASE_MS = 5 * 60 * 1000;

type ContactSnapshot = {
  id: string;
  email: string;
  prenom: string;
  nom: string;
  status: 'ACTIVE' | 'UNSUBSCRIBED' | 'BOUNCED' | 'COMPLAINED';
  consentSource: string | null;
  consentAt: Date | null;
  isRoleAddress: boolean;
  mxStatus: 'VALID' | 'INVALID' | 'UNKNOWN' | 'NOT_CHECKED';
};

function isEligibleContact(contact: ContactSnapshot) {
  const email = normalizeEmail(contact.email);
  return contact.status === 'ACTIVE' && Boolean(contact.consentSource?.trim()) && Boolean(contact.consentAt) &&
    !contact.isRoleAddress && contact.mxStatus !== 'INVALID' && isValidEmail(email) && !isDisposableEmail(email);
}

function parsedBlocks(value: Prisma.JsonValue | null): EmailTemplateBlock[] {
  if (!Array.isArray(value)) throw new Error('Le contenu de la campagne est invalide.');
  const parsed = z.array(emailTemplateBlockSchema).min(1).max(40).safeParse(value);
  if (!parsed.success) throw new Error('Le contenu de la campagne n’est plus valide. Modifiez ou recréez le brouillon.');
  if (new Set(parsed.data.map((block) => block.id)).size !== parsed.data.length) {
    throw new Error('Le contenu de la campagne contient des blocs dupliqués. Modifiez ou recréez le brouillon.');
  }
  return parsed.data as EmailTemplateBlock[];
}

function nextImmediateRunAt() {
  return !hasQStashConfigured()
    ? new Date()
    : new Date(Date.now() + 1_500);
}

function jobErrorMessage(error: unknown) {
  if (error instanceof z.ZodError) return 'Paramètres de campagne invalides.';
  const message = error instanceof Error ? error.message : '';
  if (/audience|segment|liste|contenu|AUTH_SECRET|APP_URL|MAIL_PROVIDER|SMTP_|QSTASH_|domaine|expéditeur|SMTP_FROM_EMAIL/i.test(message)) {
    return message.slice(0, 450);
  }
  return 'Erreur temporaire du worker de campagne.';
}

async function createNextJob(
  tx: Prisma.TransactionClient,
  campaignId: string,
  kind: 'PREPARE' | 'SEND',
  runAt: Date,
  cursorId?: string | null,
) {
  const campaign = await tx.campaign.update({
    where: { id: campaignId },
    data: { queueSequence: { increment: 1 } },
    select: { queueSequence: true },
  });
  return tx.campaignJob.create({
    data: { campaignId, sequence: campaign.queueSequence, kind, runAt, cursorId: cursorId ?? null },
  });
}

async function completePrepareBatch(job: CampaignJob, contacts: ContactSnapshot[]) {
  const safeContacts = contacts.filter(isEligibleContact);
  const rows = safeContacts.map((contact) => {
    const id = randomUUID();
    return {
      id,
      campaignId: job.campaignId,
      contactId: contact.id,
      unsubscribeTokenHash: sha256Hex(deriveCampaignToken('unsubscribe', id)),
      trackingTokenHash: sha256Hex(deriveCampaignToken('tracking', id)),
    };
  });
  const nextCursor = contacts.at(-1)?.id ?? null;
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const current = await tx.campaign.findUnique({ where: { id: job.campaignId }, select: { status: true } });
    if (!current || ['CANCELLED', 'COMPLETED', 'FAILED'].includes(current.status)) {
      await tx.campaignJob.updateMany({
        where: { id: job.id, status: 'PROCESSING' },
        data: { status: 'CANCELLED', lockedAt: null, completedAt: now },
      });
      return;
    }
    if (rows.length) await tx.campaignDelivery.createMany({ data: rows, skipDuplicates: true });
    if (contacts.length > safeContacts.length) {
      await tx.campaign.update({ where: { id: job.campaignId }, data: { skippedCount: { increment: contacts.length - safeContacts.length } } });
    }
    await tx.campaignJob.update({
      where: { id: job.id },
      data: { status: 'COMPLETED', lockedAt: null, completedAt: now, lastError: null },
    });

    if (contacts.length > 0 && nextCursor) {
      await createNextJob(tx, job.campaignId, 'PREPARE', nextImmediateRunAt(), nextCursor);
      return;
    }

    const totalRecipients = await tx.campaignDelivery.count({ where: { campaignId: job.campaignId } });
    if (!totalRecipients) {
      await tx.campaign.update({
        where: { id: job.campaignId },
        data: {
          status: 'FAILED',
          totalRecipients: 0,
          completedAt: now,
          lastError: 'Aucun destinataire ne remplit les critères de consentement et d’éligibilité.',
        },
      });
      return;
    }
    const campaign = await tx.campaign.update({
      where: { id: job.campaignId },
      data: { totalRecipients, lastError: null },
      select: { scheduledAt: true },
    });
    await createNextJob(tx, job.campaignId, 'SEND', campaign.scheduledAt && campaign.scheduledAt > now ? campaign.scheduledAt : now);
  });
}

async function prepareCampaign(job: CampaignJob) {
  const campaign = await prisma.campaign.findUnique({ where: { id: job.campaignId } });
  if (!campaign) throw new Error('Campagne introuvable.');
  if (campaign.status === 'CANCELLED' || campaign.status === 'COMPLETED' || campaign.status === 'FAILED') {
    await prisma.campaignJob.updateMany({ where: { id: job.id, status: 'PROCESSING' }, data: { status: 'CANCELLED', lockedAt: null, completedAt: new Date() } });
    return;
  }
  const audience = campaignAudienceSnapshotSchema.safeParse(campaign.audience);
  if (!audience.success) throw new Error('Audience de campagne invalide.');
  parsedBlocks(campaign.content);
  if (!campaign.subject?.trim()) throw new Error('L’objet de la campagne est obligatoire.');
  const audienceWhere = await campaignAudienceWhere(audience.data);
  const cursorWhere: Prisma.ContactWhereInput = job.cursorId ? { id: { gt: job.cursorId } } : {};
  const snapshotWhere: Prisma.ContactWhereInput = campaign.snapshotAt ? { createdAt: { lte: campaign.snapshotAt } } : {};
  const contacts = await prisma.contact.findMany({
    where: { AND: [audienceWhere, cursorWhere, snapshotWhere] },
    select: {
      id: true, email: true, prenom: true, nom: true, status: true, consentSource: true,
      consentAt: true, isRoleAddress: true, mxStatus: true,
    },
    orderBy: { id: 'asc' },
    take: PREPARE_BATCH_SIZE,
  });
  await completePrepareBatch(job, contacts as ContactSnapshot[]);
}

function utcHourStart(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), value.getUTCHours()));
}

function utcDayStart(value: Date) {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

async function reserveBucket(tx: Prisma.TransactionClient, period: 'HOUR' | 'DAY', bucketStart: Date, limit: number) {
  await tx.$executeRaw`
    INSERT INTO "campaign_send_buckets" ("id", "period", "bucketStart", "reserved", "createdAt", "updatedAt")
    VALUES (${randomUUID()}, ${period}::"CampaignRatePeriod", ${bucketStart}, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT ("period", "bucketStart") DO NOTHING
  `;
  const rows = await tx.$queryRaw<Array<{ reserved: number }>>`
    UPDATE "campaign_send_buckets"
    SET "reserved" = "reserved" + 1, "updatedAt" = CURRENT_TIMESTAMP
    WHERE "period" = ${period}::"CampaignRatePeriod"
      AND "bucketStart" = ${bucketStart}
      AND "reserved" < ${limit}
    RETURNING "reserved"
  `;
  return rows.length > 0;
}

async function releaseBucket(tx: Prisma.TransactionClient, period: 'HOUR' | 'DAY', bucketStart: Date) {
  await tx.$executeRaw`
    UPDATE "campaign_send_buckets"
    SET "reserved" = GREATEST("reserved" - 1, 0), "updatedAt" = CURRENT_TIMESTAMP
    WHERE "period" = ${period}::"CampaignRatePeriod" AND "bucketStart" = ${bucketStart}
  `;
}

async function reserveSendSlot(now = new Date()) {
  const settings = await prisma.deliverabilitySettings.upsert({
    where: { id: 'default' }, update: {}, create: { id: 'default' },
  });
  const limits = getWarmupLimits(settings, now);
  const dailyLimit = limits.dailyLimit ?? 1_000_000;
  const hourlyLimit = limits.hourlyLimit;
  const dayStart = utcDayStart(now);
  const hourStart = utcHourStart(now);
  return prisma.$transaction(async (tx) => {
    if (!await reserveBucket(tx, 'DAY', dayStart, dailyLimit)) {
      const retryAt = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
      return { reserved: false, retryAt };
    }
    if (!await reserveBucket(tx, 'HOUR', hourStart, hourlyLimit)) {
      await releaseBucket(tx, 'DAY', dayStart);
      const retryAt = new Date(hourStart.getTime() + 60 * 60 * 1000);
      return { reserved: false, retryAt };
    }
    return { reserved: true, retryAt: null as Date | null };
  });
}

function smtpFailureSummary(error: unknown) {
  const record = error && typeof error === 'object' ? error as { code?: unknown; responseCode?: unknown } : {};
  if (typeof record.responseCode === 'number') return `Le serveur SMTP a refusé le message (code ${record.responseCode}).`;
  if (typeof record.code === 'string' && /^[A-Z0-9_]{2,40}$/i.test(record.code)) return `Échec SMTP (${record.code}). Aucun renvoi automatique n’a été tenté.`;
  return 'Le serveur SMTP n’a pas confirmé la livraison. Aucun renvoi automatique n’a été tenté afin d’éviter un doublon.';
}

async function markSkipped(deliveryId: string, campaignId: string, reason: string, status: 'SKIPPED' | 'UNSUBSCRIBED' = 'SKIPPED') {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const updated = await tx.campaignDelivery.updateMany({
      where: { id: deliveryId, status: 'SENDING' },
      data: { status, lockedAt: null, failureMessage: reason },
    });
    if (updated.count) {
      await tx.campaign.update({ where: { id: campaignId }, data: { skippedCount: { increment: 1 } } });
    }
  });
  return now;
}

async function recordSendResult({
  deliveryId,
  campaignId,
  success,
  messageId,
  error,
}: {
  deliveryId: string;
  campaignId: string;
  success: boolean;
  messageId: string;
  error?: unknown;
}) {
  const now = new Date();
  const failureMessage = success ? null : smtpFailureSummary(error);
  await prisma.$transaction(async (tx) => {
    const delivery = await tx.campaignDelivery.updateMany({
      where: { id: deliveryId, status: 'SENDING' },
      data: {
        status: success ? 'SENT' : 'FAILED',
        messageId,
        sentAt: success ? now : null,
        lockedAt: null,
        failureMessage,
      },
    });
    if (!delivery.count) return;
    await tx.campaign.update({
      where: { id: campaignId },
      data: success ? { sentCount: { increment: 1 } } : { failedCount: { increment: 1 } },
    });
    await tx.campaignEvent.create({
      data: {
        campaignId,
        deliveryId,
        type: success ? 'SENT' : 'FAILED',
        source: 'internal',
        metadata: success ? undefined : { message: failureMessage },
        occurredAt: now,
      },
    });
  });
}

async function pauseForReadiness(campaignId: string, jobId: string, error: string) {
  await prisma.$transaction(async (tx) => {
    await tx.campaign.updateMany({
      where: { id: campaignId, status: { in: ['SCHEDULED', 'SENDING'] } },
      data: { status: 'PAUSED', lastError: error },
    });
    await tx.campaignJob.updateMany({
      where: { id: jobId, status: 'PROCESSING' },
      data: { status: 'CANCELLED', lockedAt: null, completedAt: new Date(), lastError: error.slice(0, 500) },
    });
  });
}

async function finishSendJob(job: CampaignJob, nextRunAt?: Date) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const campaign = await tx.campaign.findUnique({ where: { id: job.campaignId }, select: { status: true } });
    await tx.campaignJob.updateMany({
      where: { id: job.id, status: 'PROCESSING' },
      data: { status: 'COMPLETED', lockedAt: null, completedAt: now, lastError: null },
    });
    if (!campaign || !['SCHEDULED', 'SENDING'].includes(campaign.status)) return;
    const pending = await tx.campaignDelivery.count({ where: { campaignId: job.campaignId, status: 'PENDING' } });
    if (pending > 0) {
      await createNextJob(tx, job.campaignId, 'SEND', nextRunAt ?? nextImmediateRunAt());
      return;
    }
    const inFlight = await tx.campaignDelivery.findFirst({
      where: { campaignId: job.campaignId, status: 'SENDING' },
      orderBy: { lockedAt: 'asc' },
      select: { lockedAt: true },
    });
    if (inFlight) {
      const retryAt = inFlight.lockedAt
        ? new Date(Math.max(now.getTime() + 1_000, inFlight.lockedAt.getTime() + JOB_LEASE_MS + 1_000))
        : new Date(now.getTime() + JOB_LEASE_MS + 1_000);
      await createNextJob(tx, job.campaignId, 'SEND', retryAt);
      return;
    }
    await tx.campaign.update({
      where: { id: job.campaignId },
      data: { status: 'COMPLETED', completedAt: now, lastError: null },
    });
  });
}

async function sendCampaignBatch(job: CampaignJob) {
  let campaign = await prisma.campaign.findUnique({ where: { id: job.campaignId } });
  if (!campaign) throw new Error('Campagne introuvable.');
  if (campaign.status === 'PAUSED') {
    await prisma.campaignJob.updateMany({ where: { id: job.id, status: 'PROCESSING' }, data: { status: 'CANCELLED', lockedAt: null, completedAt: new Date() } });
    return;
  }
  if (campaign.status === 'CANCELLED' || campaign.status === 'COMPLETED' || campaign.status === 'FAILED') {
    await prisma.campaignJob.updateMany({ where: { id: job.id, status: 'PROCESSING' }, data: { status: 'CANCELLED', lockedAt: null, completedAt: new Date() } });
    return;
  }
  if (job.runAt.getTime() > Date.now() + 2_000) {
    await prisma.campaignJob.updateMany({
      where: { id: job.id, status: 'PROCESSING' },
      data: { status: 'PENDING', lockedAt: null, dispatchedAt: null, dispatchAttempt: { increment: 1 } },
    });
    return;
  }

  await recoverStaleDeliveries(campaign.id);
  let blocks: EmailTemplateBlock[];
  try {
    blocks = parsedBlocks(campaign.content);
  } catch (error) {
    await pauseForReadiness(job.campaignId, job.id, error instanceof Error ? error.message : 'Contenu invalide.');
    return;
  }
  if (!campaign.subject?.trim()) {
    await pauseForReadiness(job.campaignId, job.id, 'L’objet de la campagne est obligatoire.');
    return;
  }

  let sender = campaign.senderId
    ? await prisma.senderIdentity.findUnique({ where: { id: campaign.senderId }, include: { domain: true } })
    : null;
  let smtpAccount = campaign.smtpAccountId
    ? await prisma.smtpAccount.findUnique({ where: { id: campaign.smtpAccountId } })
    : null;
  const isAutoRotate = !campaign.senderId && !campaign.smtpAccountId;
  const enabledPool = isAutoRotate
    ? await prisma.smtpAccount.findMany({ where: { isEnabled: true }, orderBy: [{ isDefault: 'desc' }, { updatedAt: 'asc' }] })
    : [];
  const envTransport = isAutoRotate ? getEnvSmtpTransport() : null;
  let readiness = campaignReadiness(sender, smtpAccount, { enabledSmtpCount: enabledPool.length });
  if (!readiness.ready || (!sender && !smtpAccount && !enabledPool.length && !envTransport)) {
    const reason = readiness.checks.filter((check) => check.required && !check.ready).map((check) => check.detail).join(' ')
      || 'Aucun compte SMTP actif n’est configuré.';
    await pauseForReadiness(job.campaignId, job.id, reason);
    return;
  }
  const origin = getPublicAppOrigin();
  const messageDomain = new URL(origin).hostname;
  const started = await prisma.campaign.updateMany({
    where: { id: campaign.id, status: { in: ['SCHEDULED', 'SENDING'] } },
    data: { status: 'SENDING', startedAt: campaign.startedAt ?? new Date(), lastError: null },
  });
  if (!started.count) {
    await prisma.campaignJob.updateMany({ where: { id: job.id, status: 'PROCESSING' }, data: { status: 'CANCELLED', lockedAt: null, completedAt: new Date() } });
    return;
  }

  let processed = 0;
  let rotationCounter = job.sequence;
  let delayedUntil: Date | undefined;
  while (processed < SEND_BATCH_SIZE) {
    const currentCampaign = await prisma.campaign.findUnique({ where: { id: campaign.id }, select: { status: true } });
    if (!currentCampaign || currentCampaign.status !== 'SENDING') break;
    const candidate = await prisma.campaignDelivery.findFirst({
      where: { campaignId: campaign.id, status: 'PENDING' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: { contact: true },
    });
    if (!candidate) break;
    const claimedAt = new Date();
    const claimed = await prisma.campaignDelivery.updateMany({
      where: { id: candidate.id, status: 'PENDING' },
      data: { status: 'SENDING', lockedAt: claimedAt, attempts: { increment: 1 } },
    });
    if (!claimed.count) continue;
    processed += 1;

    const contact = candidate.contact as ContactSnapshot;
    if (!isEligibleContact(contact)) {
      await markSkipped(candidate.id, campaign.id, 'Le contact ne remplit plus les critères d’éligibilité au moment de l’envoi.', contact.status === 'UNSUBSCRIBED' ? 'UNSUBSCRIBED' : 'SKIPPED');
      continue;
    }
    const unsubscribeToken = deriveCampaignToken('unsubscribe', candidate.id);
    const trackingToken = deriveCampaignToken('tracking', candidate.id);
    if (sha256Hex(unsubscribeToken) !== candidate.unsubscribeTokenHash || sha256Hex(trackingToken) !== candidate.trackingTokenHash) {
      await prisma.campaignDelivery.updateMany({
        where: { id: candidate.id, status: 'SENDING' },
        data: { status: 'FAILED', lockedAt: null, failureMessage: 'Jetons de suivi invalides ; aucun message n’a été envoyé.' },
      });
      await prisma.campaign.update({
        where: { id: campaign.id },
        data: { failedCount: { increment: 1 }, status: 'PAUSED', lastError: 'AUTH_SECRET a changé depuis la création de la file. Recréez la campagne avant tout envoi.' },
      });
      break;
    }

    const freshContact = await prisma.contact.findUnique({
      where: { id: candidate.contactId },
      select: { id: true, email: true, prenom: true, nom: true, status: true, consentSource: true, consentAt: true, isRoleAddress: true, mxStatus: true },
    });
    if (!freshContact || !isEligibleContact(freshContact as ContactSnapshot)) {
      await markSkipped(candidate.id, campaign.id, 'Le contact a été désinscrit, supprimé ou rendu inéligible avant l’envoi.', freshContact?.status === 'UNSUBSCRIBED' ? 'UNSUBSCRIBED' : 'SKIPPED');
      continue;
    }
    const beforeSend = await prisma.campaign.findUnique({ where: { id: campaign.id }, select: { status: true } });
    if (!beforeSend || beforeSend.status !== 'SENDING') {
      await prisma.campaignDelivery.updateMany({
        where: { id: candidate.id, status: 'SENDING' },
        data: { status: beforeSend?.status === 'CANCELLED' ? 'CANCELLED' : 'PENDING', lockedAt: null },
      });
      break;
    }

    sender = campaign.senderId
      ? await prisma.senderIdentity.findUnique({ where: { id: campaign.senderId }, include: { domain: true } })
      : null;
    smtpAccount = campaign.smtpAccountId
      ? await prisma.smtpAccount.findUnique({ where: { id: campaign.smtpAccountId } })
      : null;
    const activePool = isAutoRotate
      ? await prisma.smtpAccount.findMany({ where: { isEnabled: true }, orderBy: [{ isDefault: 'desc' }, { updatedAt: 'asc' }] })
      : [];
    const fallbackEnv = isAutoRotate ? getEnvSmtpTransport() : null;
    readiness = campaignReadiness(sender, smtpAccount, { enabledSmtpCount: activePool.length });
    if (!readiness.ready || (!sender && !smtpAccount && !activePool.length && !fallbackEnv)) {
      const reason = readiness.checks.filter((check) => check.required && !check.ready).map((check) => check.detail).join(' ')
        || 'Aucun compte SMTP actif n’est disponible.';
      await prisma.campaignDelivery.updateMany({ where: { id: candidate.id, status: 'SENDING' }, data: { status: 'PENDING', lockedAt: null } });
      await pauseForReadiness(job.campaignId, job.id, reason);
      return;
    }

    let smtpTransport: CampaignSmtpTransport | null = null;
    let chosenAccount = smtpAccount;

    if (chosenAccount) {
      const dayStart = utcDayStart(new Date());
      const sentToday = await prisma.campaignDelivery.count({
        where: {
          campaign: { smtpAccountId: chosenAccount.id },
          status: { in: ['SENT', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED'] },
          sentAt: { gte: dayStart },
        },
      });
      if (sentToday >= chosenAccount.dailyLimit) {
        await prisma.campaignDelivery.updateMany({ where: { id: candidate.id, status: 'SENDING' }, data: { status: 'PENDING', lockedAt: null } });
        delayedUntil = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        break;
      }
    } else if (isAutoRotate) {
      const dayStart = utcDayStart(new Date());
      if (activePool.length > 0) {
        for (let offset = 0; offset < activePool.length; offset += 1) {
          const candidateAcc = activePool[(rotationCounter + offset) % activePool.length]!;
          const sentToday = await prisma.campaignDelivery.count({
            where: {
              campaign: { smtpAccountId: candidateAcc.id },
              status: { in: ['SENT', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED'] },
              sentAt: { gte: dayStart },
            },
          });
          if (sentToday < candidateAcc.dailyLimit) {
            chosenAccount = candidateAcc;
            rotationCounter += offset + 1;
            break;
          }
        }
      }
      if (!chosenAccount && fallbackEnv) {
        smtpTransport = fallbackEnv;
      } else if (!chosenAccount && !fallbackEnv) {
        await prisma.campaignDelivery.updateMany({ where: { id: candidate.id, status: 'SENDING' }, data: { status: 'PENDING', lockedAt: null } });
        delayedUntil = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
        break;
      }
    }

    const slot = await reserveSendSlot();
    if (!slot.reserved) {
      await prisma.campaignDelivery.updateMany({ where: { id: candidate.id, status: 'SENDING' }, data: { status: 'PENDING', lockedAt: null } });
      delayedUntil = slot.retryAt ?? new Date(Date.now() + 60_000);
      break;
    }

    if (chosenAccount) {
      try {
        const { proxy } = await resolveVpnProxyForAccount({
          fromEmail: chosenAccount.fromEmail,
          host: chosenAccount.host,
          providerPreset: chosenAccount.providerPreset,
          vpnMode: (chosenAccount as { vpnMode?: string }).vpnMode ?? 'auto',
        });
        smtpTransport = {
          host: chosenAccount.host,
          port: chosenAccount.port,
          username: chosenAccount.username,
          password: decryptSecret(chosenAccount.encryptedPassword),
          fromEmail: chosenAccount.fromEmail,
          fromName: chosenAccount.fromName,
          replyTo: chosenAccount.replyTo,
          proxy,
        };
      } catch (transportErr) {
        await prisma.campaignDelivery.updateMany({ where: { id: candidate.id, status: 'SENDING' }, data: { status: 'PENDING', lockedAt: null } });
        const errMsg = transportErr instanceof Error && /SMTP|VPN|Proxy/i.test(transportErr.message)
          ? transportErr.message
          : 'Impossible de déchiffrer le mot de passe SMTP. Réenregistrez ce compte dans Comptes d’envoi.';
        await pauseForReadiness(job.campaignId, job.id, errMsg);
        return;
      }
    }

    const messageId = candidate.messageId || `assurialis.${candidate.id}@${messageDomain}`;
    await prisma.campaignDelivery.updateMany({
      where: { id: candidate.id, status: 'SENDING', messageId: null },
      data: { messageId },
    });
    try {
      await sendSmtpCampaignEmail({
        sender,
        smtpTransport,
        to: normalizeEmail(freshContact.email),
        contact: { email: normalizeEmail(freshContact.email), prenom: freshContact.prenom, nom: freshContact.nom },
        content: { subject: campaign.subject, preheader: campaign.preheader ?? '', blocks },
        deliveryId: candidate.id,
        messageId,
      });
      await recordSendResult({ deliveryId: candidate.id, campaignId: campaign.id, success: true, messageId });
    } catch (error) {
      console.warn(`SMTP send failed for campaign delivery ${candidate.id}; no automatic retry was attempted.`);
      await recordSendResult({ deliveryId: candidate.id, campaignId: campaign.id, success: false, messageId, error });
    }
  }

  campaign = await prisma.campaign.findUnique({ where: { id: campaign.id } });
  if (!campaign) return;
  if (campaign.status === 'PAUSED' || campaign.status === 'CANCELLED') {
    await prisma.campaignJob.updateMany({ where: { id: job.id, status: 'PROCESSING' }, data: { status: 'COMPLETED', lockedAt: null, completedAt: new Date() } });
    return;
  }
  await finishSendJob(job, delayedUntil);
}

async function recoverStaleDeliveries(campaignId?: string) {
  const cutoff = new Date(Date.now() - JOB_LEASE_MS);
  const failureMessage = 'Le worker s’est interrompu pendant l’envoi ; résultat SMTP incertain. Aucun renvoi automatique.';
  const stale = await prisma.campaignDelivery.findMany({
    where: { status: 'SENDING', lockedAt: { lt: cutoff }, ...(campaignId ? { campaignId } : {}) },
    select: { id: true, campaignId: true },
  });
  let recovered = 0;
  const now = new Date();
  for (const row of stale) {
    const changed = await prisma.$transaction(async (tx) => {
      const updated = await tx.campaignDelivery.updateMany({
        where: { id: row.id, status: 'SENDING', lockedAt: { lt: cutoff } },
        data: { status: 'FAILED', lockedAt: null, failureMessage },
      });
      if (!updated.count) return false;
      await tx.campaign.update({ where: { id: row.campaignId }, data: { failedCount: { increment: 1 } } });
      await tx.campaignEvent.create({
        data: {
          campaignId: row.campaignId,
          deliveryId: row.id,
          type: 'FAILED',
          source: 'recovery',
          metadata: { message: failureMessage },
          occurredAt: now,
        },
      });
      return true;
    });
    if (changed) recovered += 1;
  }
  return recovered;
}

async function recoverStaleJob(job: CampaignJob) {
  const cutoff = new Date(Date.now() - JOB_LEASE_MS);
  if (job.kind === 'SEND') await recoverStaleDeliveries(job.campaignId);
  await prisma.campaignJob.updateMany({
    where: { id: job.id, status: 'PROCESSING', lockedAt: { lt: cutoff } },
    data: {
      status: 'PENDING', lockedAt: null, dispatchedAt: null,
      dispatchAttempt: { increment: 1 },
      lastError: 'Worker expiré ; le job peut être repris sans renvoyer les messages déjà confirmés.',
    },
  });
}

async function claimCampaignJob(jobId: string) {
  let job = await prisma.campaignJob.findUnique({ where: { id: jobId } });
  if (!job) return { job: null, acquired: false, busy: false };
  if (job.status === 'PROCESSING') {
    if (!job.lockedAt || Date.now() - job.lockedAt.getTime() > JOB_LEASE_MS) {
      await recoverStaleJob(job);
      job = await prisma.campaignJob.findUnique({ where: { id: jobId } });
    } else {
      return { job, acquired: false, busy: true };
    }
  }
  if (!job || job.status !== 'PENDING') return { job, acquired: false, busy: false };
  const update = await prisma.campaignJob.updateMany({
    where: { id: job.id, status: 'PENDING' },
    data: { status: 'PROCESSING', lockedAt: new Date(), attempts: { increment: 1 }, lastError: null },
  });
  if (!update.count) return { job: await prisma.campaignJob.findUnique({ where: { id: jobId } }), acquired: false, busy: true };
  return { job: await prisma.campaignJob.findUnique({ where: { id: jobId } }), acquired: true, busy: false };
}

export async function processCampaignJob(jobId: string) {
  const existing = await prisma.campaignJob.findUnique({ where: { id: jobId }, include: { campaign: true } });
  if (!existing) throw new Error('Job de campagne introuvable.');
  if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED' || existing.status === 'FAILED') {
    const dispatch = await dispatchPendingCampaignJobs({ campaignId: existing.campaignId, limit: 20 });
    if (dispatch.failures.length) throw new Error('La publication d’un job suivant a échoué.');
    return { ok: true, status: existing.status, skipped: true };
  }
  if (existing.runAt.getTime() > Date.now() + 2_000) {
    await prisma.campaignJob.updateMany({
      where: { id: existing.id, status: 'PENDING' },
      data: { dispatchedAt: null, dispatchAttempt: { increment: 1 } },
    });
    const dispatch = await dispatchPendingCampaignJobs({ campaignId: existing.campaignId, limit: 20 });
    if (dispatch.failures.length) throw new Error('Le job programmé n’a pas pu être replanifié.');
    return { ok: true, status: 'waiting' };
  }
  const claim = await claimCampaignJob(jobId);
  if (!claim.job || !claim.acquired) {
    return { ok: true, status: claim.busy ? 'already-processing' : claim.job?.status ?? 'missing' };
  }
  const job = claim.job;
  try {
    if (job.kind === 'PREPARE') await prepareCampaign(job);
    else await sendCampaignBatch(job);
  } catch (error) {
    await prisma.campaignJob.updateMany({
      where: { id: job.id, status: 'PROCESSING' },
      data: {
        status: 'PENDING', lockedAt: null, dispatchedAt: null,
        dispatchAttempt: { increment: 1 },
        lastError: jobErrorMessage(error),
      },
    });
    throw error;
  }
  const dispatch = await dispatchPendingCampaignJobs({ campaignId: job.campaignId, limit: 20 });
  if (dispatch.failures.length) throw new Error('Un job de campagne est en attente de publication QStash.');
  return { ok: true, status: job.kind.toLowerCase() };
}

export async function recoverCampaignJobs({ limit = 100 }: { limit?: number } = {}) {
  const cutoff = new Date(Date.now() - JOB_LEASE_MS);
  const stale = await prisma.campaignJob.findMany({
    where: { status: 'PROCESSING', lockedAt: { lt: cutoff } },
    take: Math.max(1, Math.min(500, limit)),
    orderBy: { lockedAt: 'asc' },
  });
  let recovered = 0;
  for (const job of stale) {
    await recoverStaleJob(job);
    recovered += 1;
  }
  const recoveredDeliveries = await recoverStaleDeliveries();
  const dispatch = await dispatchPendingCampaignJobs({ limit });
  await prisma.campaignSendBucket.deleteMany({ where: { bucketStart: { lt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000) } } });
  return { recovered, recoveredDeliveries, ...dispatch };
}

export async function runCampaignJobsInline({ campaignId, maxMs = 40_000 }: { campaignId?: string; maxMs?: number } = {}) {
  const startedAt = Date.now();
  let executed = 0;
  let errors = 0;
  while (Date.now() - startedAt < maxMs) {
    const nextJob = await prisma.campaignJob.findFirst({
      where: {
        status: 'PENDING',
        runAt: { lte: new Date(Date.now() + 2_000) },
        ...(campaignId ? { campaignId } : {}),
      },
      orderBy: [{ runAt: 'asc' }, { sequence: 'asc' }],
      select: { id: true },
    });
    if (!nextJob) break;
    try {
      await processCampaignJob(nextJob.id);
      executed += 1;
    } catch (error) {
      errors += 1;
      console.error('Inline campaign job failed:', error instanceof Error ? error.message : 'unknown');
      break;
    }
  }
  const remaining = await prisma.campaignJob.count({
    where: { status: 'PENDING', ...(campaignId ? { campaignId } : {}) },
  });
  return { executed, errors, remaining };
}
