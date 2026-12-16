import { after, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { campaignReadiness } from '@/lib/campaign-readiness';
import { dispatchPendingCampaignJobs, hasQStashConfigured } from '@/lib/campaign-queue';
import { runCampaignJobsInline } from '@/lib/campaign-worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };
const actionSchema = z.object({ action: z.enum(['pause', 'resume', 'cancel']) }).strict();

export async function POST(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Action de campagne invalide.' }, { status: 422 });
  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });

  if (parsed.data.action === 'pause') {
    if (!['SCHEDULED', 'SENDING'].includes(campaign.status)) return NextResponse.json({ error: 'Cette campagne ne peut pas être mise en pause.' }, { status: 409 });
    await prisma.$transaction([
      prisma.campaign.update({ where: { id }, data: { status: 'PAUSED' } }),
      prisma.campaignJob.updateMany({ where: { campaignId: id, kind: 'SEND', status: 'PENDING' }, data: { status: 'CANCELLED', completedAt: new Date() } }),
    ]);
    await prisma.activityLog.create({ data: { actor: user.email, action: 'campaign.paused', entity: 'Campaign', entityId: id } });
    return NextResponse.json({ ok: true, status: 'PAUSED' });
  }

  if (parsed.data.action === 'cancel') {
    if (!['SCHEDULED', 'SENDING', 'PAUSED'].includes(campaign.status)) return NextResponse.json({ error: 'Cette campagne ne peut pas être annulée.' }, { status: 409 });
    await prisma.$transaction(async (tx) => {
      await tx.campaign.update({ where: { id }, data: { status: 'CANCELLED', completedAt: new Date() } });
      await tx.campaignDelivery.updateMany({ where: { campaignId: id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
      await tx.campaignJob.updateMany({ where: { campaignId: id, status: 'PENDING' }, data: { status: 'CANCELLED', completedAt: new Date() } });
    });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'campaign.cancelled', entity: 'Campaign', entityId: id } });
    return NextResponse.json({ ok: true, status: 'CANCELLED' });
  }

  if (campaign.status !== 'PAUSED') return NextResponse.json({ error: 'Seule une campagne en pause peut reprendre.' }, { status: 409 });
  const sender = campaign.senderId
    ? await prisma.senderIdentity.findUnique({ where: { id: campaign.senderId }, include: { domain: true } })
    : null;
  const smtpAccount = campaign.smtpAccountId
    ? await prisma.smtpAccount.findUnique({ where: { id: campaign.smtpAccountId } })
    : null;
  const enabledSmtpCount = await prisma.smtpAccount.count({ where: { isEnabled: true } });
  const readiness = campaignReadiness(sender, smtpAccount, { enabledSmtpCount });
  if (!readiness.ready) {
    return NextResponse.json({ error: 'La configuration d’envoi n’est pas prête ; la campagne reste en pause.', readiness }, { status: 409 });
  }

  const result = await prisma.$transaction(async (tx) => {
    const changed = await tx.campaign.updateMany({ where: { id, status: 'PAUSED' }, data: { status: 'SCHEDULED', lastError: null } });
    if (!changed.count) return { conflict: true as const };
    const prepJobs = await tx.campaignJob.count({ where: { campaignId: id, kind: 'PREPARE', status: { in: ['PENDING', 'PROCESSING'] } } });
    const pendingSendJobs = await tx.campaignJob.count({ where: { campaignId: id, kind: 'SEND', status: 'PENDING' } });
    const outstandingDeliveries = await tx.campaignDelivery.count({ where: { campaignId: id, status: { in: ['PENDING', 'SENDING'] } } });
    if (prepJobs || pendingSendJobs) return { conflict: false as const, jobCreated: false };
    if (!outstandingDeliveries) {
      await tx.campaign.update({ where: { id }, data: { status: 'COMPLETED', completedAt: new Date() } });
      return { conflict: false as const, jobCreated: false };
    }
    const sequence = await tx.campaign.update({ where: { id }, data: { queueSequence: { increment: 1 } }, select: { queueSequence: true } });
    const scheduledAt = campaign.scheduledAt && campaign.scheduledAt > new Date() ? campaign.scheduledAt : new Date();
    await tx.campaignJob.create({ data: { campaignId: id, sequence: sequence.queueSequence, kind: 'SEND', runAt: scheduledAt } });
    return { conflict: false as const, jobCreated: true };
  });
  if (result.conflict) return NextResponse.json({ error: 'La campagne a changé d’état. Actualisez la page.' }, { status: 409 });
  await prisma.activityLog.create({ data: { actor: user.email, action: 'campaign.resumed', entity: 'Campaign', entityId: id } });
  if (!hasQStashConfigured()) {
    after(async () => {
      try {
        await runCampaignJobsInline({ campaignId: id, maxMs: 48_000 });
      } catch (err) {
        console.error('Background campaign resume failed:', err instanceof Error ? err.message : 'unknown');
      }
    });
    return NextResponse.json({ ok: true, status: 'SCHEDULED', queued: true, directMode: true, startedBackground: true }, { status: 202 });
  }
  const dispatch = await dispatchPendingCampaignJobs({ campaignId: id, limit: 20 });
  if (dispatch.failures.length) return NextResponse.json({ ok: true, status: 'SCHEDULED', queued: false, message: 'La campagne reprendra lorsque le job en attente sera publié.' }, { status: 202 });
  return NextResponse.json({ ok: true, status: 'SCHEDULED', queued: true });
}
