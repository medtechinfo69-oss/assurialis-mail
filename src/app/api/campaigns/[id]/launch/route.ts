import { after, NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { campaignAudienceSchema, campaignAudienceWhere, snapshotCampaignAudience } from '@/lib/campaign-audience';
import { campaignDraftSchema, formatCampaignDraftIssues } from '@/lib/campaign-validation';
import { campaignReadiness } from '@/lib/campaign-readiness';
import { dispatchPendingCampaignJobs, hasQStashConfigured } from '@/lib/campaign-queue';
import { processCampaignJob, runCampaignJobsInline } from '@/lib/campaign-worker';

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
    smtpAccountId: campaign.smtpAccountId,
    templateId: campaign.templateId,
    templateName: campaign.templateName,
    audience: campaign.audience,
    blocks: campaign.content,
  });
  if (!audience.success || !draft.success) {
    const details = draft.success ? [] : formatCampaignDraftIssues(draft.error);
    if (!audience.success) details.push('Audience : les critères enregistrés ne sont pas valides.');
    return NextResponse.json({ error: `Brouillon invalide. Corrigez les champs suivants : ${details.join(' ')}`, issues: draft.success ? [] : draft.error.issues }, { status: 422 });
  }

  const sender = campaign.senderId
    ? await prisma.senderIdentity.findUnique({ where: { id: campaign.senderId }, include: { domain: true } })
    : null;
  const smtpAccount = campaign.smtpAccountId
    ? await prisma.smtpAccount.findUnique({ where: { id: campaign.smtpAccountId } })
    : null;
  const enabledSmtpCount = await prisma.smtpAccount.count({ where: { isEnabled: true } });
  const readiness = campaignReadiness(sender, smtpAccount, { enabledSmtpCount });
  if (!readiness.ready) {
    return NextResponse.json({
      error: readiness.checks.filter((c) => c.required && !c.ready).map((c) => c.detail).join(' ')
        || 'Ajoutez au moins un compte e-mail (Gmail, Outlook, Yahoo, Mailjet, Amazon SES) dans Comptes d’envoi.',
      readiness,
    }, { status: 409 });
  }
  const scheduledAt = parsedRequest.data.scheduledAt ? new Date(parsedRequest.data.scheduledAt) : new Date();
  const now = new Date();
  if (scheduledAt.getTime() < now.getTime() - 60_000) return NextResponse.json({ error: 'La date de programmation doit être dans le futur.' }, { status: 422 });
  if (scheduledAt.getTime() > now.getTime() + 30 * 24 * 60 * 60 * 1000) return NextResponse.json({ error: 'La programmation est limitée aux 30 prochains jours.' }, { status: 422 });

  try {
    const audienceSnapshot = await snapshotCampaignAudience(audience.data);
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
    if (!hasQStashConfigured() && scheduledAt.getTime() <= now.getTime() + 60_000) {
      // Run fast PREPARE batch(es) so PENDING delivery rows exist immediately (e.g. 400 restants),
      // then stream sending in background via after() so the UI tracks 400 -> 399 -> ... in real time.
      const prepStart = Date.now();
      while (Date.now() - prepStart < 6_000) {
        const nextPrep = await prisma.campaignJob.findFirst({
          where: { campaignId: id, kind: 'PREPARE', status: 'PENDING' },
          orderBy: { sequence: 'asc' },
          select: { id: true },
        });
        if (!nextPrep) break;
        await processCampaignJob(nextPrep.id);
      }
      const updated = await prisma.campaign.findUnique({
        where: { id },
        select: { id: true, status: true, totalRecipients: true, sentCount: true, failedCount: true, skippedCount: true, scheduledAt: true },
      });
      after(async () => {
        try {
          await runCampaignJobsInline({ campaignId: id, maxMs: 48_000 });
        } catch (err) {
          console.error('Background campaign send failed:', err instanceof Error ? err.message : 'unknown');
        }
      });
      return NextResponse.json({
        campaign: updated,
        queued: true,
        directMode: true,
        startedBackground: true,
        message: `Envoi démarré en temps réel (${updated?.totalRecipients ?? eligibleCount} destinataire(s) prêt(s)).`,
      }, { status: 202 });
    }
    const dispatch = await dispatchPendingCampaignJobs({ campaignId: id, limit: 10 });
    const updated = await prisma.campaign.findUnique({ where: { id }, select: { id: true, status: true, totalRecipients: true, scheduledAt: true } });
    if (dispatch.failures.length) {
      return NextResponse.json({
        campaign: updated,
        queued: false,
        message: 'La campagne est enregistrée ; la publication sera retentée automatiquement.',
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
