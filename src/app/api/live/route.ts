import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { hasQStashConfigured } from '@/lib/campaign-queue';
import { getEnvSmtpTransport } from '@/lib/email/smtp-accounts';
import { getWarmupLimits } from '@/lib/deliverability/warmup';
import {
  computeCampaignDeliveryProgress,
  computeQuotaRemaining,
  estimateEtaMinutes,
  utcDayStart,
  utcHourStart,
  type DeliveryStatusCounts,
  type LiveSnapshot,
} from '@/lib/live-metrics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const SENT_DELIVERY_STATUSES = ['SENT', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED'] as const;

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const now = new Date();
  const dayStart = utcDayStart(now);
  const hourStart = utcHourStart(now);
  const last60s = new Date(now.getTime() - 60_000);

  try {
    const [
      statusRows,
      flagged,
      hotLeads,
      enabledSmtpAccounts,
      recentCampaigns,
      totalCampaigns,
      templateCount,
      domainCount,
      totalSentAgg,
      globalEngAgg,
      todayEventRows,
      sentTodayTotal,
      sentLast60s,
      autoRotateSentToday,
      deliverabilitySettings,
      hourBucket,
      dayBucket,
      workflows,
      forms,
      activeImport,
      latestImport,
      recentEvents,
      recentActivity,
      dueJobs,
      smsCampaignCount,
      smsSentToday,
      smsDeliveredToday,
      smsFailedToday,
      smsQueued,
      smsProcessing,
      recentSmsMessages,
    ] = await Promise.all([
      prisma.contact.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.contact.count({ where: { isRoleAddress: true } }),
      prisma.contact.count({ where: { engagementScore: { gte: 70 }, status: 'ACTIVE' } }),
      prisma.smtpAccount.findMany({
        where: { isEnabled: true },
        orderBy: [{ isDefault: 'desc' }, { fromEmail: 'asc' }],
        select: { id: true, label: true, fromEmail: true, fromName: true, dailyLimit: true, isEnabled: true },
      }).catch(() => [] as Array<{ id: string; label: string; fromEmail: string; fromName: string; dailyLimit: number; isEnabled: boolean }>),
      prisma.campaign.findMany({
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        take: 25,
        select: {
          id: true,
          name: true,
          subject: true,
          status: true,
          smtpAccountId: true,
          totalRecipients: true,
          sentCount: true,
          failedCount: true,
          skippedCount: true,
          scheduledAt: true,
          startedAt: true,
          completedAt: true,
          updatedAt: true,
          lastError: true,
        },
      }),
      prisma.campaign.count(),
      prisma.emailTemplate.count().catch(() => 0),
      prisma.sendingDomain.count().catch(() => 0),
      prisma.campaign.aggregate({
        _sum: { sentCount: true, failedCount: true, skippedCount: true },
      }),
      prisma.campaignDelivery.aggregate({
        _sum: { openCount: true, clickCount: true },
      }),
      prisma.campaignEvent.groupBy({
        by: ['type'],
        where: { occurredAt: { gte: dayStart } },
        _count: { _all: true },
      }),
      prisma.campaignDelivery.count({
        where: { status: { in: [...SENT_DELIVERY_STATUSES] }, sentAt: { gte: dayStart } },
      }),
      prisma.campaignDelivery.count({
        where: { status: { in: [...SENT_DELIVERY_STATUSES] }, sentAt: { gte: last60s } },
      }),
      prisma.campaignDelivery.count({
        where: {
          campaign: { smtpAccountId: null },
          status: { in: [...SENT_DELIVERY_STATUSES] },
          sentAt: { gte: dayStart },
        },
      }),
      prisma.deliverabilitySettings.findUnique({ where: { id: 'default' } }).catch(() => null),
      prisma.campaignSendBucket.findUnique({
        where: { period_bucketStart: { period: 'HOUR', bucketStart: hourStart } },
        select: { reserved: true },
      }).catch(() => null),
      prisma.campaignSendBucket.findUnique({
        where: { period_bucketStart: { period: 'DAY', bucketStart: dayStart } },
        select: { reserved: true },
      }).catch(() => null),
      prisma.automationWorkflow.findMany({ select: { id: true, enabled: true, totalRuns: true } }).catch(() => [] as Array<{ id: string; enabled: boolean; totalRuns: number }>),
      prisma.signupForm.findMany({ select: { id: true, enabled: true, submissionsCount: true } }).catch(() => [] as Array<{ id: string; enabled: boolean; submissionsCount: number }>),
      prisma.importJob.findFirst({
        where: { ownerId: user.id, status: { in: ['QUEUED', 'PREPARING', 'PROCESSING'] } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, originalName: true, status: true, totalRows: true, processedRows: true, importedCount: true, createdAt: true },
      }),
      prisma.importJob.findFirst({
        where: { ownerId: user.id },
        orderBy: { createdAt: 'desc' },
        select: { id: true, originalName: true, status: true, totalRows: true, processedRows: true, importedCount: true, createdAt: true },
      }),
      prisma.campaignEvent.findMany({
        orderBy: { occurredAt: 'desc' },
        take: 14,
        select: {
          id: true,
          campaignId: true,
          type: true,
          source: true,
          url: true,
          occurredAt: true,
          campaign: { select: { name: true } },
          delivery: { select: { contact: { select: { email: true, prenom: true, nom: true } } } },
        },
      }),
      prisma.activityLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 12,
        select: { id: true, actor: true, action: true, entity: true, entityId: true, metadata: true, createdAt: true },
      }),
      prisma.campaignJob.findMany({
        where: {
          status: 'PENDING',
          runAt: { lte: new Date(now.getTime() + 2_000) },
          campaign: { status: { in: ['SCHEDULED', 'SENDING'] } },
        },
        select: { campaignId: true },
        distinct: ['campaignId'],
        take: 10,
      }).catch(() => [] as Array<{ campaignId: string }>),
      prisma.smsCampaign.count().catch(() => 0),
      prisma.smsMessage.count({ where: { status: { in: ['SENT', 'DELIVERED'] }, sentAt: { gte: dayStart } } }).catch(() => 0),
      prisma.smsMessage.count({ where: { status: 'DELIVERED', deliveredAt: { gte: dayStart } } }).catch(() => 0),
      prisma.smsMessage.count({ where: { status: { in: ['FAILED', 'UNDELIVERED'] }, updatedAt: { gte: dayStart } } }).catch(() => 0),
      prisma.smsMessage.count({ where: { status: 'QUEUED' } }).catch(() => 0),
      prisma.smsMessage.count({ where: { status: 'PROCESSING' } }).catch(() => 0),
      prisma.smsMessage.findMany({
        orderBy: { updatedAt: 'desc' }, take: 7,
        select: { id: true, phone: true, status: true, lastError: true, updatedAt: true, campaign: { select: { name: true } } },
      }).catch(() => [] as Array<{ id: string; phone: string; status: string; lastError: string | null; updatedAt: Date; campaign: { name: string } }>),
    ]);

    const campaignIds = recentCampaigns.map((c) => c.id);
    const [deliveryStatusRows, deliveryEngRows, accountSentTodayCounts] = await Promise.all([
      campaignIds.length
        ? prisma.campaignDelivery.groupBy({
            by: ['campaignId', 'status'],
            where: { campaignId: { in: campaignIds } },
            _count: { _all: true },
          })
        : Promise.resolve([] as Array<{ campaignId: string; status: string; _count: { _all: number } }>),
      campaignIds.length
        ? prisma.campaignDelivery.groupBy({
            by: ['campaignId'],
            where: { campaignId: { in: campaignIds } },
            _sum: { openCount: true, clickCount: true },
          })
        : Promise.resolve([] as Array<{ campaignId: string; _sum: { openCount: number | null; clickCount: number | null } }>),
      Promise.all(
        enabledSmtpAccounts.map((acc) =>
          prisma.campaignDelivery.count({
            where: {
              campaign: { smtpAccountId: acc.id },
              status: { in: [...SENT_DELIVERY_STATUSES] },
              sentAt: { gte: dayStart },
            },
          }),
        ),
      ),
    ]);

    const statusByCampaign = new Map<string, DeliveryStatusCounts>();
    for (const row of deliveryStatusRows) {
      const current = statusByCampaign.get(row.campaignId) ?? {};
      current[row.status] = row._count._all;
      statusByCampaign.set(row.campaignId, current);
    }
    const engByCampaign = new Map<string, { opens: number; clicks: number }>();
    for (const row of deliveryEngRows) {
      engByCampaign.set(row.campaignId, {
        opens: row._sum.openCount ?? 0,
        clicks: row._sum.clickCount ?? 0,
      });
    }

    const contactCounts: Record<string, number> = {};
    let totalContacts = 0;
    for (const row of statusRows) {
      contactCounts[row.status] = row._count._all;
      totalContacts += row._count._all;
    }

    const todayEvents: Record<string, number> = {};
    for (const row of todayEventRows) {
      todayEvents[row.type] = row._count._all;
    }

    const envTransport = getEnvSmtpTransport();
    const envExtra = envTransport && !enabledSmtpAccounts.some((a) => a.fromEmail === envTransport.fromEmail) ? 1 : 0;
    const smtpCount = enabledSmtpAccounts.length + envExtra;
    const dailyCapacity = enabledSmtpAccounts.reduce((s, a) => s + a.dailyLimit, 0) + (envExtra ? 400 : 0);

    const accounts = enabledSmtpAccounts.map((acc, idx) => {
      const sent = accountSentTodayCounts[idx] ?? 0;
      return {
        id: acc.id,
        label: acc.label,
        fromEmail: acc.fromEmail,
        fromName: acc.fromName,
        dailyLimit: acc.dailyLimit,
        sentToday: sent,
        remainingToday: computeQuotaRemaining(acc.dailyLimit, sent),
        isEnabled: acc.isEnabled,
      };
    });

    const mappedCampaigns = recentCampaigns.map((c) => {
      const progress = computeCampaignDeliveryProgress({
        status: c.status,
        totalRecipients: c.totalRecipients,
        sentCount: c.sentCount,
        failedCount: c.failedCount,
        skippedCount: c.skippedCount,
        deliveryStatuses: statusByCampaign.get(c.id),
      });
      const eng = engByCampaign.get(c.id) ?? { opens: 0, clicks: 0 };
      return {
        id: c.id,
        name: c.name,
        subject: c.subject,
        status: c.status,
        smtpAccountId: c.smtpAccountId,
        totalRecipients: c.totalRecipients,
        sentCount: c.sentCount,
        failedCount: c.failedCount,
        skippedCount: c.skippedCount,
        pendingCount: progress.pendingCount,
        inFlightCount: progress.inFlightCount,
        remainingCount: progress.remainingCount,
        progressPct: progress.progressPct,
        opens: eng.opens,
        clicks: eng.clicks,
        lastError: c.lastError,
        scheduledAt: c.scheduledAt ? c.scheduledAt.toISOString() : null,
        startedAt: c.startedAt ? c.startedAt.toISOString() : null,
        completedAt: c.completedAt ? c.completedAt.toISOString() : null,
        updatedAt: c.updatedAt.toISOString(),
      };
    });

    const activeCampaigns = mappedCampaigns.filter((c) => c.status === 'SENDING' || c.status === 'SCHEDULED');
    const pausedCampaigns = mappedCampaigns.filter((c) => c.status === 'PAUSED');
    const totalRecipientsActive = activeCampaigns.reduce((s, c) => s + c.totalRecipients, 0);
    const sentActive = activeCampaigns.reduce((s, c) => s + c.sentCount, 0);
    const failedActive = activeCampaigns.reduce((s, c) => s + c.failedCount, 0);
    const skippedActive = activeCampaigns.reduce((s, c) => s + c.skippedCount, 0);
    const pendingDeliveries = activeCampaigns.reduce((s, c) => s + c.pendingCount, 0);
    const inFlightDeliveries = activeCampaigns.reduce((s, c) => s + c.inFlightCount, 0);
    const remainingActive = activeCampaigns.reduce((s, c) => s + c.remainingCount, 0);

    const warmupLimits = deliverabilitySettings
      ? getWarmupLimits(deliverabilitySettings, now)
      : { dailyLimit: null as number | null, hourlyLimit: 100 };
    const sentThisHour = hourBucket?.reserved ?? 0;
    const sentTodayBucket = dayBucket?.reserved ?? 0;

    const dueCampaignIds = dueJobs.map((j) => j.campaignId);
    const hasActiveWork =
      activeCampaigns.some((c) => c.status === 'SENDING') ||
      dueCampaignIds.length > 0 ||
      (smsQueued + smsProcessing) > 0 ||
      Boolean(activeImport);

    const snapshot: LiveSnapshot = {
      serverTime: now.toISOString(),
      qstashConfigured: hasQStashConfigured(),
      hasActiveWork,
      dueCampaignIds,
      contacts: {
        total: totalContacts,
        active: contactCounts.ACTIVE ?? 0,
        unsubscribed: contactCounts.UNSUBSCRIBED ?? 0,
        bounced: contactCounts.BOUNCED ?? 0,
        complained: contactCounts.COMPLAINED ?? 0,
        flagged,
        hotLeads,
      },
      smtp: {
        count: smtpCount,
        dailyCapacity,
        sentToday: sentTodayTotal,
        remainingToday: computeQuotaRemaining(dailyCapacity, sentTodayTotal),
        autoRotateSentToday,
        envFromEmail: envExtra && envTransport ? envTransport.fromEmail : null,
        accounts,
      },
      sendingQueue: {
        activeCampaignsCount: activeCampaigns.length,
        pausedCampaignsCount: pausedCampaigns.length,
        totalRecipientsActive,
        sentActive,
        failedActive,
        skippedActive,
        pendingDeliveries,
        inFlightDeliveries,
        remainingActive,
        sentLast60s,
        etaMinutes: estimateEtaMinutes(remainingActive, sentLast60s),
      },
      today: {
        sent: sentTodayTotal,
        delivered: todayEvents.DELIVERED ?? 0,
        opens: todayEvents.OPEN ?? 0,
        clicks: todayEvents.CLICK ?? 0,
        bounces: todayEvents.BOUNCED ?? 0,
        complained: todayEvents.COMPLAINED ?? 0,
        unsubscribed: todayEvents.UNSUBSCRIBED ?? 0,
        failed: todayEvents.FAILED ?? 0,
      },
      totals: {
        campaignCount: totalCampaigns,
        templateCount,
        domainCount,
        sentAll: totalSentAgg._sum.sentCount ?? 0,
        failedAll: totalSentAgg._sum.failedCount ?? 0,
        skippedAll: totalSentAgg._sum.skippedCount ?? 0,
        opensAll: globalEngAgg._sum.openCount ?? 0,
        clicksAll: globalEngAgg._sum.clickCount ?? 0,
      },
      deliverability: {
        warmupEnabled: deliverabilitySettings?.warmupEnabled ?? false,
        hourlyLimit: warmupLimits.hourlyLimit,
        sentThisHour,
        remainingThisHour: computeQuotaRemaining(warmupLimits.hourlyLimit, sentThisHour),
        dailyLimitBucket: warmupLimits.dailyLimit,
        sentTodayBucket,
      },
      automations: {
        total: workflows.length,
        active: workflows.filter((w) => w.enabled).length,
        totalRuns: workflows.reduce((s, w) => s + (w.totalRuns ?? 0), 0),
        formsCount: forms.length,
        formsActive: forms.filter((f) => f.enabled).length,
        totalSubmissions: forms.reduce((s, f) => s + (f.submissionsCount ?? 0), 0),
      },
      campaigns: mappedCampaigns,
      imports: {
        activeJob: activeImport
          ? { ...activeImport, createdAt: activeImport.createdAt.toISOString() }
          : null,
        latestImport: latestImport
          ? { ...latestImport, createdAt: latestImport.createdAt.toISOString() }
          : null,
      },
      recentEvents: recentEvents.map((e) => ({
        id: e.id,
        campaignId: e.campaignId,
        campaignName: e.campaign.name,
        contactEmail: e.delivery.contact.email,
        contactName: [e.delivery.contact.prenom, e.delivery.contact.nom].filter(Boolean).join(' ').trim(),
        type: e.type,
        source: e.source,
        url: e.url,
        occurredAt: e.occurredAt.toISOString(),
      })),
      recentActivity: recentActivity.map((a) => ({
        id: a.id,
        actor: a.actor,
        action: a.action,
        entity: a.entity,
        entityId: a.entityId,
        metadata: a.metadata && typeof a.metadata === 'object' && !Array.isArray(a.metadata)
          ? (a.metadata as Record<string, unknown>)
          : null,
        createdAt: a.createdAt.toISOString(),
      })),
      sms: {
        campaignCount: smsCampaignCount,
        sentToday: smsSentToday,
        deliveredToday: smsDeliveredToday,
        failedToday: smsFailedToday,
        queued: smsQueued,
        processing: smsProcessing,
        recentMessages: recentSmsMessages.map((item) => ({
          id: item.id,
          campaignName: item.campaign.name,
          maskedPhone: item.phone.replace(/\d(?=\d{4})/g, '•'),
          status: item.status,
          lastError: item.lastError,
          updatedAt: item.updatedAt.toISOString(),
        })),
      },
    };

    return NextResponse.json(snapshot, {
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    });
  } catch (error) {
    console.error('Live snapshot failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Impossible de charger les données temps réel.' }, { status: 500 });
  }
}
