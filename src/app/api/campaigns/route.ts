import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { BUILT_IN_TEMPLATES, type EmailTemplateBlock } from '@/lib/email/templates';
import { campaignDraftSchema } from '@/lib/campaign-validation';
import { campaignAudienceWhere } from '@/lib/campaign-audience';
import { campaignReadiness } from '@/lib/campaign-readiness';
import { hasSenderAccount } from '@/lib/senders/select';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const [campaigns, senders, savedTemplates, lists, segments, deliverability, providerSetting] = await Promise.all([
      prisma.campaign.findMany({
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        take: 100,
        include: { sender: { select: { id: true, displayName: true, email: true, status: true } } },
      }),
      prisma.senderIdentity.findMany({ include: { domain: true }, orderBy: [{ status: 'asc' }, { email: 'asc' }] }),
      prisma.emailTemplate.findMany({ orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }] }),
      prisma.contactList.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { members: true } } } }),
      prisma.savedSegment.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, filters: true } }),
      prisma.deliverabilitySettings.findUnique({ where: { id: 'default' } }),
      prisma.messagingProvider.findFirst({ where: { channel: 'EMAIL', isDefault: true }, select: { provider: true, configured: true } }),
    ]);
    const mailProvider = providerSetting?.configured ? providerSetting.provider : process.env.MAIL_PROVIDER || 'ses';
    const senderAccountFlags = await Promise.all(senders.map(sender => hasSenderAccount(sender.domain.domain)));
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
      campaigns: campaigns.map((campaign) => ({
        id: campaign.id,
        name: campaign.name,
        subject: campaign.subject,
        preheader: campaign.preheader,
        templateId: campaign.templateId,
        templateName: campaign.templateName,
        audience: campaign.audience,
        sender: campaign.sender,
        status: campaign.status,
        scheduledAt: campaign.scheduledAt,
        snapshotAt: campaign.snapshotAt,
        startedAt: campaign.startedAt,
        completedAt: campaign.completedAt,
        totalRecipients: campaign.totalRecipients,
        sentCount: campaign.sentCount,
        failedCount: campaign.failedCount,
        skippedCount: campaign.skippedCount,
        opens: deliveryMap.get(campaign.id)?._sum.openCount ?? 0,
        clicks: deliveryMap.get(campaign.id)?._sum.clickCount ?? 0,
        deliveryStatuses: statusMap.get(campaign.id) ?? {},
        lastError: campaign.lastError,
        createdAt: campaign.createdAt,
        updatedAt: campaign.updatedAt,
      })),
      senders: senders.map((sender, index) => {
        const readiness = campaignReadiness(sender, senderAccountFlags[index] ?? false, mailProvider);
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
      templates,
      lists: lists.map(({ _count, ...list }) => ({ id: list.id, name: list.name, memberCount: _count.members })),
      segments: segments.map(({ id, name }) => ({ id, name })),
      readiness: campaignReadiness(null, false, mailProvider),
      warmup: deliverability ? {
        enabled: deliverability.warmupEnabled,
        startedAt: deliverability.warmupStartedAt,
        hourlyLimit: deliverability.hourlyLimit,
      } : null,
    });
  } catch (error) {
    console.error('Campaign workspace load failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({
      error: 'Impossible de charger les campagnes. Vérifiez que la migration Phase 4 est appliquée.',
      storageAvailable: false,
    }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = campaignDraftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez le nom, l’objet, l’audience et le contenu de la campagne.' }, { status: 422 });
  try {
    await campaignAudienceWhere(parsed.data.audience);
    if (parsed.data.senderId) {
      const sender = await prisma.senderIdentity.findUnique({ where: { id: parsed.data.senderId }, select: { id: true } });
      if (!sender) return NextResponse.json({ error: 'L’identité expéditeur sélectionnée est introuvable.' }, { status: 422 });
    }
    const campaign = await prisma.campaign.create({
      data: {
        name: parsed.data.name,
        subject: parsed.data.subject,
        preheader: parsed.data.preheader,
        senderId: parsed.data.senderId || null,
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
