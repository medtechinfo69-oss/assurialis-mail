import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { hasQStashConfigured } from '@/lib/campaign-queue';
import { runCampaignJobsInline } from '@/lib/campaign-worker';
import { computeCampaignDeliveryProgress } from '@/lib/live-metrics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(_request: Request, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;

  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      totalRecipients: true,
      sentCount: true,
      failedCount: true,
      skippedCount: true,
    },
  });
  if (!campaign) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });

  if (hasQStashConfigured()) {
    return NextResponse.json({ ok: true, mode: 'qstash', busy: false, status: campaign.status });
  }

  if (!['SCHEDULED', 'SENDING'].includes(campaign.status)) {
    return NextResponse.json({ ok: true, busy: false, status: campaign.status, remainingCount: 0 });
  }

  // Prevent overlapping background batches when after() or another tab is actively processing.
  const activeProcessing = await prisma.campaignJob.count({
    where: {
      campaignId: id,
      status: 'PROCESSING',
      lockedAt: { gte: new Date(Date.now() - 60_000) },
    },
  });
  if (activeProcessing > 0) {
    return NextResponse.json({ ok: true, busy: true, status: campaign.status });
  }

  const nextDue = await prisma.campaignJob.findFirst({
    where: { campaignId: id, status: 'PENDING', runAt: { lte: new Date(Date.now() + 2_000) } },
    select: { id: true },
  });
  if (!nextDue) {
    const nextFuture = await prisma.campaignJob.findFirst({
      where: { campaignId: id, status: 'PENDING' },
      orderBy: { runAt: 'asc' },
      select: { runAt: true },
    });
    return NextResponse.json({
      ok: true,
      busy: false,
      status: campaign.status,
      nextDueAt: nextFuture?.runAt ? nextFuture.runAt.toISOString() : null,
    });
  }

  const inline = await runCampaignJobsInline({ campaignId: id, maxMs: 25_000 });
  const [updated, statusRows] = await Promise.all([
    prisma.campaign.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        totalRecipients: true,
        sentCount: true,
        failedCount: true,
        skippedCount: true,
      },
    }),
    prisma.campaignDelivery.groupBy({
      by: ['status'],
      where: { campaignId: id },
      _count: { _all: true },
    }),
  ]);
  const deliveryStatuses = Object.fromEntries(statusRows.map((r) => [r.status, r._count._all]));
  const progress = updated
    ? computeCampaignDeliveryProgress({
        status: updated.status,
        totalRecipients: updated.totalRecipients,
        sentCount: updated.sentCount,
        failedCount: updated.failedCount,
        skippedCount: updated.skippedCount,
        deliveryStatuses,
      })
    : { pendingCount: 0, inFlightCount: 0, remainingCount: 0, progressPct: 0 };

  return NextResponse.json(
    {
      ok: true,
      busy: false,
      inline,
      campaign: updated ? { ...updated, ...progress } : null,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
