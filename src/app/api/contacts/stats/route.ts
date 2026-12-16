import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { getEnvSmtpTransport } from '@/lib/email/smtp-accounts';
import { computeQuotaRemaining, utcDayStart } from '@/lib/live-metrics';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const dayStart = utcDayStart(new Date());
  const [statusRows, flagged, hotLeads, campaignCount, latestImport, enabledSmtpAccounts, sentToday, remainingToSend] = await Promise.all([
    prisma.contact.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.contact.count({ where: { isRoleAddress: true } }),
    prisma.contact.count({ where: { engagementScore: { gte: 70 }, status: 'ACTIVE' } }),
    prisma.campaign.count(),
    prisma.importJob.findFirst({
      where: { ownerId: user.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, originalName: true, status: true, totalRows: true, processedRows: true, createdAt: true },
    }),
    prisma.smtpAccount.findMany({
      where: { isEnabled: true },
      select: { fromEmail: true, dailyLimit: true },
    }).catch(() => [] as Array<{ fromEmail: string; dailyLimit: number }>),
    prisma.campaignDelivery.count({
      where: { status: { in: ['SENT', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED'] }, sentAt: { gte: dayStart } },
    }),
    prisma.campaignDelivery.count({
      where: { status: { in: ['PENDING', 'SENDING'] }, campaign: { status: { in: ['SCHEDULED', 'SENDING'] } } },
    }),
  ]);

  const counts: Record<string, number> = {};
  let total = 0;
  for (const row of statusRows) {
    counts[row.status] = row._count._all;
    total += row._count._all;
  }

  const envTransport = getEnvSmtpTransport();
  const envExtra = envTransport && !enabledSmtpAccounts.some((a) => a.fromEmail === envTransport.fromEmail) ? 1 : 0;
  const smtpCount = enabledSmtpAccounts.length + envExtra;
  const dailyCapacity = enabledSmtpAccounts.reduce((s, a) => s + a.dailyLimit, 0) + (envExtra ? 400 : 0);

  return NextResponse.json({
    total,
    active: counts.ACTIVE ?? 0,
    unsubscribed: counts.UNSUBSCRIBED ?? 0,
    bounced: counts.BOUNCED ?? 0,
    complained: counts.COMPLAINED ?? 0,
    flagged,
    hotLeads,
    campaignCount,
    smtpCount,
    dailyCapacity,
    sentToday,
    remainingToday: computeQuotaRemaining(dailyCapacity, sentToday),
    remainingToSend,
    latestImport,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
