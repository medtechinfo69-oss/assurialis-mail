import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const [campaigns, campaignTotals, events, qualifiedLeads, complaints, unsubscribes, suppressionEvents, smsMessages, smsSuppressed] = await Promise.all([
      prisma.campaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, name: true, status: true, totalRecipients: true, sentCount: true, failedCount: true, createdAt: true } }),
      prisma.campaign.aggregate({ _sum: { sentCount: true, failedCount: true } }),
      prisma.campaignEvent.groupBy({ by: ['type'], _count: { _all: true } }),
      prisma.contact.count({ where: { status: 'ACTIVE', consentRecords: { some: { noticeAcknowledged: true, partnerOptIn: true } } } }),
      prisma.contact.count({ where: { status: 'COMPLAINED' } }),
      prisma.contact.count({ where: { status: 'UNSUBSCRIBED' } }),
      prisma.campaignEvent.findMany({ where: { type: { in: ['COMPLAINED', 'UNSUBSCRIBED'] } }, orderBy: { occurredAt: 'desc' }, take: 30, select: { id: true, type: true, source: true, occurredAt: true, campaign: { select: { name: true } }, delivery: { select: { contact: { select: { email: true } } } } } }),
      prisma.smsMessage.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.suppressionEntry.count({ where: { channel: 'SMS', reason: 'STOP' } }),
    ]);
    const totals = Object.fromEntries(events.map(e => [e.type, e._count._all]));
    const sms = Object.fromEntries(smsMessages.map(e => [e.status, e._count._all]));
    const sent = campaignTotals._sum.sentCount ?? 0;
    const failures = campaignTotals._sum.failedCount ?? 0;
    const opens = totals.OPEN ?? 0;
    const clicks = totals.CLICK ?? 0;
    return NextResponse.json({ campaigns, suppressionEvents, totals: { sent, failed: failures, delivered: totals.DELIVERED ?? 0, opens, clicks, leads: qualifiedLeads, complaints, unsubscribes, smsSent: sms.SENT ?? 0, smsDelivered: sms.DELIVERED ?? 0, smsFailed: (sms.FAILED ?? 0) + (sms.UNDELIVERED ?? 0), smsQueued: (sms.QUEUED ?? 0) + (sms.PROCESSING ?? 0), smsStops: smsSuppressed, openRate: sent ? opens / sent : 0, ctr: sent ? clicks / sent : 0 } });
  } catch (error) {
    console.error('Analytics load failed:', error);
    return NextResponse.json({ error: 'Impossible de charger les statistiques.' }, { status: 500 });
  }
}
