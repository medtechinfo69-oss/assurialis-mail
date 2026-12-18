import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { campaignAudienceSchema, campaignAudienceWhere, campaignAudienceSourceWhere, snapshotCampaignAudience } from '@/lib/campaign-audience';
import { campaignDraftSchema } from '@/lib/campaign-validation';
import { campaignReadiness } from '@/lib/campaign-readiness';
import { campaignQueueConfigured, dispatchPendingCampaignJobs } from '@/lib/campaign-queue';
import { hasSenderAccount } from '@/lib/senders/select';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };
const launchSchema = z.object({ scheduledAt: z.string().datetime().optional() }).strict();

export async function POST(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsedRequest = launchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsedRequest.success) return NextResponse.json({ error: 'Date de programmation invalide.' }, { status: 422 });

  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });
  if (campaign.status !== 'DRAFT') return NextResponse.json({ error: 'Seuls les brouillons peuvent être programmés.' }, { status: 409 });
  const audience = campaignAudienceSchema.safeParse(campaign.audience);
  const draft = campaignDraftSchema.safeParse({
    name: campaign.name,
    subject: campaign.subject,
    preheader: campaign.preheader ?? '',
    senderId: campaign.senderId,
    templateId: campaign.templateId,
    templateName: campaign.templateName,
    audience: campaign.audience,
    blocks: campaign.content,
  });
  if (!audience.success || !draft.success) return NextResponse.json({ error: 'Le brouillon est incomplet ou invalide. Ouvrez-le et corrigez les champs avant l’envoi.' }, { status: 422 });

  const sender = campaign.senderId
    ? await prisma.senderIdentity.findUnique({ where: { id: campaign.senderId }, include: { domain: true } })
    : null;
  const [accountReady, providerSetting] = await Promise.all([
    sender ? hasSenderAccount(sender.domain.domain) : Promise.resolve(false),
    prisma.messagingProvider.findFirst({ where: { channel: 'EMAIL', isDefault: true }, select: { provider: true, configured: true } }),
  ]);
  const mailProvider = providerSetting?.configured ? providerSetting.provider : process.env.MAIL_PROVIDER || 'ses';
  const readiness = campaignReadiness(sender, accountReady, mailProvider);
  if (!readiness.ready) {
    return NextResponse.json({
      error: 'L’envoi est verrouillé tant que la configuration SMTP, la file signée et l’identité vérifiée ne sont pas prêtes.',
      readiness,
    }, { status: 409 });
  }
  if (!campaignQueueConfigured()) {
    return NextResponse.json({ error: 'Configurez QStash et ses clés de signature avant de lancer une campagne.' }, { status: 409 });
  }
  const scheduledAt = parsedRequest.data.scheduledAt ? new Date(parsedRequest.data.scheduledAt) : new Date();
  const now = new Date();
  if (scheduledAt.getTime() < now.getTime() - 60_000) return NextResponse.json({ error: 'La date de programmation doit être dans le futur.' }, { status: 422 });
  if (scheduledAt.getTime() > now.getTime() + 30 * 24 * 60 * 60 * 1000) return NextResponse.json({ error: 'La programmation est limitée aux 30 prochains jours.' }, { status: 422 });
  if (process.env.NODE_ENV === 'development' && !process.env.QSTASH_TOKEN && scheduledAt.getTime() > now.getTime() + 2_000) {
    return NextResponse.json({ error: 'QStash est requis pour une programmation future en développement.' }, { status: 409 });
  }

  try {
    const audienceSnapshot = await snapshotCampaignAudience(audience.data);
    const sourceWhere = await campaignAudienceSourceWhere(audienceSnapshot);
    const missingConsent = await prisma.contact.findMany({ where: { AND: [sourceWhere, { status: 'ACTIVE', isRoleAddress: false, mxStatus: { not: 'INVALID' }, OR: [{ consentSource: null }, { consentSource: '' }, { consentAt: null }, { consentRecords: { none: { noticeAcknowledged: true, partnerOptIn: true } } }] }] }, select: { id: true, email: true }, take: 101 });
    if (missingConsent.length) return NextResponse.json({ error: `${missingConsent.length > 100 ? 'Plus de 100' : missingConsent.length} destinataire(s) sans preuve de consentement explicite. Campagne bloquée.`, missingConsent: missingConsent.slice(0, 100) }, { status: 422 });
    const where = await campaignAudienceWhere(audienceSnapshot);
    const eligibleCount = await prisma.contact.count({ where });
    if (!eligibleCount) return NextResponse.json({ error: 'Aucun contact éligible dans cette audience. Vérifiez le consentement, les suppressions et les filtres.' }, { status: 422 });
    const created = await prisma.$transaction(async (tx) => {
      const changed = await tx.campaign.updateMany({
        where: { id, status: 'DRAFT' },
        data: {
          status: 'SCHEDULED',
          scheduledAt,
          snapshotAt: now,
          totalRecipients: eligibleCount,
          sentCount: 0,
          failedCount: 0,
          skippedCount: 0,
          lastError: null,
          completedAt: null,
          audience: audienceSnapshot as unknown as Prisma.InputJsonValue,
        },
      });
      if (!changed.count) return null;
      const sequence = await tx.campaign.update({ where: { id }, data: { queueSequence: { increment: 1 } }, select: { queueSequence: true } });
      const job = await tx.campaignJob.create({
        data: { campaignId: id, sequence: sequence.queueSequence, kind: 'PREPARE', runAt: now },
      });
      return { jobId: job.id };
    });
    if (!created) return NextResponse.json({ error: 'Cette campagne a déjà été lancée.' }, { status: 409 });
    await prisma.activityLog.create({
      data: {
        actor: user.email,
        action: 'campaign.scheduled',
        entity: 'Campaign',
        entityId: id,
        metadata: { scheduledAt: scheduledAt.toISOString(), eligibleCount },
      },
    });
    const dispatch = await dispatchPendingCampaignJobs({ campaignId: id, limit: 10 });
    const updated = await prisma.campaign.findUnique({ where: { id }, select: { id: true, status: true, totalRecipients: true, scheduledAt: true } });
    if (dispatch.failures.length) {
      return NextResponse.json({
        campaign: updated,
        queued: false,
        message: 'La campagne est enregistrée ; la publication sera retentée par le job de récupération.',
      }, { status: 202 });
    }
    return NextResponse.json({ campaign: updated, queued: true }, { status: 202 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      console.error('Campaign launch database error:', error.code);
    } else {
      console.error('Campaign launch failed:', error instanceof Error ? error.message : 'unknown error');
    }
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Impossible de programmer cette campagne.' }, { status: 500 });
  }
}
