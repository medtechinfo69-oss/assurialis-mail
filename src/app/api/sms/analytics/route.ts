import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';

const SENT = ['SENT', 'DELIVERED'];
const FAILED = ['FAILED', 'UNDELIVERED'];
const PENDING = ['QUEUED', 'PROCESSING'];

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const daysParam = request.nextUrl.searchParams.get('days') ?? '30';
  const days = daysParam === 'all' ? null : Math.max(7, Math.min(365, Number(daysParam) || 30));
  const since = days ? new Date(Date.now() - days * 86_400_000) : null;
  const messageWhere = since ? { createdAt: { gte: since } } : {};
  const campaignWhere = since ? { createdAt: { gte: since } } : {};

  try {
    const [statusRows, campaigns, campaignStatusRows, messages] = await Promise.all([
      prisma.smsMessage.groupBy({ by: ['status'], where: messageWhere, _count: { _all: true } }),
      prisma.smsCampaign.findMany({
        where: campaignWhere,
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, name: true, senderId: true, status: true, totalCount: true, createdAt: true },
      }),
      prisma.smsMessage.groupBy({
        by: ['campaignId', 'status'],
        where: { ...messageWhere, campaignId: { in: (await prisma.smsCampaign.findMany({ where: campaignWhere, select: { id: true } })).map((row) => row.id) } },
        _count: { _all: true },
      }),
      prisma.smsMessage.findMany({
        where: messageWhere,
        orderBy: { sentAt: 'asc' },
        take: 20_000,
        select: { status: true, sentAt: true, deliveredAt: true, updatedAt: true, createdAt: true },
      }),
    ]);

    const counts: Record<string, number> = {};
    for (const row of statusRows) counts[row.status] = row._count._all;
    const sent = SENT.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
    const delivered = counts.DELIVERED ?? 0;
    const failed = FAILED.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
    const queued = PENDING.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
    const suppressed = counts.SUPPRESSED ?? 0;
    const campaignMetrics = new Map<string, Record<string, number>>();
    for (const row of campaignStatusRows) {
      const current = campaignMetrics.get(row.campaignId) ?? {};
      current[row.status] = row._count._all;
      campaignMetrics.set(row.campaignId, current);
    }

    const dayBuckets = new Map<string, { date: string; sent: number; delivered: number; failed: number }>();
    for (const message of messages) {
      const eventDate = message.sentAt ?? (FAILED.includes(message.status) ? message.updatedAt : message.createdAt);
      if (!eventDate || (since && eventDate < since)) continue;
      const date = eventDate.toISOString().slice(0, 10);
      const bucket = dayBuckets.get(date) ?? { date, sent: 0, delivered: 0, failed: 0 };
      if (SENT.includes(message.status) && message.sentAt) bucket.sent += 1;
      if (message.status === 'DELIVERED' && message.deliveredAt) bucket.delivered += 1;
      if (FAILED.includes(message.status)) bucket.failed += 1;
      dayBuckets.set(date, bucket);
    }

    return NextResponse.json({
      period: days ?? 'all',
      summary: {
        campaigns: campaigns.length,
        sent,
        delivered,
        deliveryRate: sent > 0 ? Math.round((delivered / sent) * 1000) / 10 : 0,
        failed,
        queued,
        suppressed,
      },
      daily: [...dayBuckets.values()].sort((a, b) => a.date.localeCompare(b.date)),
      campaigns: campaigns.map((campaign) => {
        const metric = campaignMetrics.get(campaign.id) ?? {};
        return {
          id: campaign.id,
          name: campaign.name,
          senderId: campaign.senderId,
          status: campaign.status,
          total: campaign.totalCount,
          sent: SENT.reduce((sum, status) => sum + (metric[status] ?? 0), 0),
          delivered: metric.DELIVERED ?? 0,
          failed: FAILED.reduce((sum, status) => sum + (metric[status] ?? 0), 0),
          queued: PENDING.reduce((sum, status) => sum + (metric[status] ?? 0), 0),
          createdAt: campaign.createdAt.toISOString(),
        };
      }),
      truncated: messages.length >= 20_000,
    }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  } catch (error) {
    console.error('SMS analytics failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Impossible de charger les analyses SMS.' }, { status: 500 });
  }
}
