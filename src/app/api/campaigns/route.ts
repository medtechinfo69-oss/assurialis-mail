import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { BUILT_IN_TEMPLATES, type EmailTemplateBlock } from '@/lib/email/templates';
import { campaignDraftSchema, formatCampaignDraftIssues } from '@/lib/campaign-validation';
import { campaignAudienceWhere } from '@/lib/campaign-audience';
import { campaignReadiness } from '@/lib/campaign-readiness';
import { getEnvSmtpTransport, isConsumerMailbox } from '@/lib/email/smtp-accounts';
import { computeCampaignDeliveryProgress } from '@/lib/live-metrics';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const [campaigns, senders, smtpAccounts, savedTemplates, lists, segments, deliverability] = await Promise.all([
      prisma.campaign.findMany({
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        take: 100,
        include: {
          sender: { select: { id: true, displayName: true, email: true, status: true } },
          smtpAccount: { select: { id: true, label: true, fromName: true, fromEmail: true, host: true, isEnabled: true, dailyLimit: true } },
        },
      }),
      prisma.senderIdentity.findMany({ include: { domain: true }, orderBy: [{ status: 'asc' }, { email: 'asc' }] }),
      prisma.smtpAccount.findMany({ orderBy: [{ isDefault: 'desc' }, { fromEmail: 'asc' }] }),
      prisma.emailTemplate.findMany({ orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }] }),
      prisma.contactList.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { members: true } } } }),
      prisma.savedSegment.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, filters: true } }),
      prisma.deliverabilitySettings.findUnique({ where: { id: 'default' } }),
    ]);
    const campaignIds = campaigns.map(({ id }) => id);
    const [deliveryStats, eventStats] = campaignIds.length ? await Promise.all([
      prisma.campaignDelivery.groupBy({
        by: ['campaignId'],
        where: { campaignId: { in: campaignIds } },
        _sum: { openCount: true, clickCount: true },
        _count: { _all: true },
      }),
      prisma.campaignDelivery.groupBy({
        by: ['campaignId', 'status'],
        where: { campaignId: { in: campaignIds } },
        _count: { _all: true },
      }),
    ]) : [[], []];
    const deliveryMap = new Map(deliveryStats.map((stats) => [stats.campaignId, stats]));
    const statusMap = new Map<string, Record<string, number>>();
    for (const stats of eventStats) {
      const map = statusMap.get(stats.campaignId) ?? {};
      map[stats.status] = stats._count._all;
      statusMap.set(stats.campaignId, map);
    }
    const templates = [
      ...BUILT_IN_TEMPLATES,
      ...savedTemplates.map((template) => ({ ...template, blocks: template.blocks as unknown as EmailTemplateBlock[], isBuiltin: false })),
    ];
    return NextResponse.json({
      campaigns: campaigns.map((campaign) => {
        const deliveryStatuses = statusMap.get(campaign.id) ?? {};
        const progress = computeCampaignDeliveryProgress({
          status: campaign.status,
          totalRecipients: campaign.totalRecipients,
          sentCount: campaign.sentCount,
          failedCount: campaign.failedCount,
          skippedCount: campaign.skippedCount,
          deliveryStatuses,
        });
        return {
          id: campaign.id,
          name: campaign.name,
          subject: campaign.subject,
          preheader: campaign.preheader,
          templateId: campaign.templateId,
          templateName: campaign.templateName,
          audience: campaign.audience,
          sender: campaign.sender ?? (campaign.smtpAccount ? {
            id: campaign.smtpAccount.id,
            displayName: campaign.smtpAccount.fromName,
            email: campaign.smtpAccount.fromEmail,
            status: campaign.smtpAccount.isEnabled ? 'VERIFIED' : 'DISABLED',
          } : null),
          smtpAccountId: campaign.smtpAccountId,
          status: campaign.status,
          scheduledAt: campaign.scheduledAt,
          snapshotAt: campaign.snapshotAt,
          startedAt: campaign.startedAt,
          completedAt: campaign.completedAt,
          totalRecipients: campaign.totalRecipients,
          sentCount: campaign.sentCount,
          failedCount: campaign.failedCount,
          skippedCount: campaign.skippedCount,
          pendingCount: progress.pendingCount,
          inFlightCount: progress.inFlightCount,
          remainingCount: progress.remainingCount,
          progressPct: progress.progressPct,
          opens: deliveryMap.get(campaign.id)?._sum.openCount ?? 0,
          clicks: deliveryMap.get(campaign.id)?._sum.clickCount ?? 0,
          deliveryStatuses,
          lastError: campaign.lastError,
          createdAt: campaign.createdAt,
          updatedAt: campaign.updatedAt,
        };
      }),
      senders: senders.map((sender) => {
        const readiness = campaignReadiness(sender);
        return {
          id: sender.id,
          email: sender.email,
          displayName: sender.displayName,
          status: sender.status,
          emailVerifiedAt: sender.emailVerifiedAt,
          replyTo: sender.replyTo,
          domain: { id: sender.domain.id, domain: sender.domain.domain, status: sender.domain.status, lastCheckedAt: sender.domain.lastCheckedAt },
          ready: readiness.checks.filter((check) => check.key === 'sender' || check.key === 'domain' || check.key === 'from').every((check) => check.ready),
        };
      }),
      smtpAccounts: smtpAccounts.map((account) => ({
        id: account.id,
        label: account.label,
        fromEmail: account.fromEmail,
        fromName: account.fromName,
        host: account.host,
        dailyLimit: account.dailyLimit,
        isEnabled: account.isEnabled,
        isConsumer: isConsumerMailbox(account.host, account.fromEmail),
      })),
      templates,
      lists: lists.map(({ _count, ...list }) => ({ id: list.id, name: list.name, memberCount: _count.members })),
      segments: segments.map(({ id, name }) => ({ id, name })),
      envSmtp: (() => {
        const env = getEnvSmtpTransport();
        return env ? { fromEmail: env.fromEmail, host: env.host, dailyLimit: 400 } : null;
      })(),
      totalDailyCapacity:
        smtpAccounts.filter((a) => a.isEnabled).reduce((sum, a) => sum + a.dailyLimit, 0) +
        (getEnvSmtpTransport() && !smtpAccounts.some((a) => a.fromEmail === getEnvSmtpTransport()?.fromEmail) ? 400 : 0),
      readiness: campaignReadiness(null, null, { enabledSmtpCount: smtpAccounts.filter((a) => a.isEnabled).length }),
      warmup: deliverability ? {
        enabled: deliverability.warmupEnabled,
        startedAt: deliverability.warmupStartedAt,
        hourlyLimit: deliverability.hourlyLimit,
      } : null,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Campaign workspace load failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({
      error: 'Impossible de charger les campagnes. Vérifiez que les migrations de base de données sont appliquées.',
      storageAvailable: false,
    }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = campaignDraftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `Campagne invalide : ${formatCampaignDraftIssues(parsed.error).join(' ')}`, issues: parsed.error.issues }, { status: 422 });
  try {
    await campaignAudienceWhere(parsed.data.audience);
    if (parsed.data.senderId) {
      const sender = await prisma.senderIdentity.findUnique({ where: { id: parsed.data.senderId }, select: { id: true } });
      if (!sender) return NextResponse.json({ error: 'L’identité expéditeur sélectionnée est introuvable.' }, { status: 422 });
    }
    if (parsed.data.smtpAccountId) {
      const account = await prisma.smtpAccount.findUnique({ where: { id: parsed.data.smtpAccountId }, select: { id: true } });
      if (!account) return NextResponse.json({ error: 'Le compte SMTP sélectionné est introuvable.' }, { status: 422 });
    }
    const campaign = await prisma.campaign.create({
      data: {
        name: parsed.data.name,
        subject: parsed.data.subject,
        preheader: parsed.data.preheader,
        senderId: parsed.data.senderId || null,
        smtpAccountId: parsed.data.smtpAccountId || null,
        templateId: parsed.data.templateId || null,
        templateName: parsed.data.templateName || null,
        audience: parsed.data.audience as unknown as Prisma.InputJsonValue,
        content: parsed.data.blocks as unknown as Prisma.InputJsonValue,
        status: 'DRAFT',
      },
    });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'campaign.created', entity: 'Campaign', entityId: campaign.id } });
    return NextResponse.json({ campaign }, { status: 201 });
  } catch (error) {
    console.error('Campaign draft creation failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Impossible d’enregistrer le brouillon.' }, { status: 500 });
  }
}
