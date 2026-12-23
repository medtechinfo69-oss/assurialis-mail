import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { campaignDraftSchema, formatCampaignDraftIssues } from '@/lib/campaign-validation';
import { campaignAudienceWhere } from '@/lib/campaign-audience';
import { computeCampaignDeliveryProgress } from '@/lib/live-metrics';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    include: {
      sender: { select: { id: true, displayName: true, email: true, status: true } },
      smtpAccount: { select: { id: true, label: true, fromName: true, fromEmail: true, host: true, isEnabled: true } },
      jobs: { orderBy: { sequence: 'desc' }, take: 5, select: { id: true, kind: true, status: true, runAt: true, lastError: true, completedAt: true } },
    },
  });
  if (!campaign) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });
  const [deliveryStats, eventStats, recentEvents] = await Promise.all([
    prisma.campaignDelivery.groupBy({
      by: ['status'],
      where: { campaignId: id },
      _count: { _all: true },
      _sum: { openCount: true, clickCount: true },
    }),
    prisma.campaignDelivery.aggregate({
      where: { campaignId: id },
      _sum: { openCount: true, clickCount: true },
    }),
    prisma.campaignEvent.findMany({
      where: { campaignId: id },
      orderBy: { occurredAt: 'desc' },
      take: 25,
      select: { type: true, source: true, url: true, metadata: true, occurredAt: true },
    }),
  ]);
  const deliveryStatuses = Object.fromEntries(deliveryStats.map((row) => [row.status, row._count._all]));
  const progress = computeCampaignDeliveryProgress({
    status: campaign.status,
    totalRecipients: campaign.totalRecipients,
    sentCount: campaign.sentCount,
    failedCount: campaign.failedCount,
    skippedCount: campaign.skippedCount,
    deliveryStatuses,
  });
  return NextResponse.json({
    campaign: {
      ...campaign,
      sender: campaign.sender ?? (campaign.smtpAccount ? {
        id: campaign.smtpAccount.id,
        displayName: campaign.smtpAccount.fromName,
        email: campaign.smtpAccount.fromEmail,
        status: campaign.smtpAccount.isEnabled ? 'VERIFIED' : 'DISABLED',
      } : null),
      opens: eventStats._sum.openCount ?? 0,
      clicks: eventStats._sum.clickCount ?? 0,
      pendingCount: progress.pendingCount,
      inFlightCount: progress.inFlightCount,
      remainingCount: progress.remainingCount,
      progressPct: progress.progressPct,
      deliveryStatuses,
      deliveryStats: Object.fromEntries(deliveryStats.map((row) => [row.status, {
        count: row._count._all, opens: row._sum.openCount ?? 0, clicks: row._sum.clickCount ?? 0,
      }])),
      events: recentEvents,
    },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = campaignDraftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `Campagne invalide : ${formatCampaignDraftIssues(parsed.error).join(' ')}`, issues: parsed.error.issues }, { status: 422 });
  const existing = await prisma.campaign.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!existing) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });
  if (existing.status !== 'DRAFT') return NextResponse.json({ error: 'Seuls les brouillons peuvent être modifiés.' }, { status: 409 });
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
    const campaign = await prisma.campaign.update({
      where: { id },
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
      },
    });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'campaign.updated', entity: 'Campaign', entityId: id } });
    return NextResponse.json({ campaign });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Impossible de modifier la campagne.' }, { status: 422 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const campaign = await prisma.campaign.findUnique({
    where: { id },
    select: { id: true, name: true, status: true, totalRecipients: true, sentCount: true },
  });
  if (!campaign) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });
  try {
    await prisma.$transaction(async (tx) => {
      await tx.campaign.delete({ where: { id } });
      await tx.activityLog.create({
        data: {
          actor: user.email,
          action: 'campaign.deleted',
          entity: 'Campaign',
          entityId: id,
          metadata: {
            name: campaign.name,
            previousStatus: campaign.status,
            totalRecipients: campaign.totalRecipients,
            sentCount: campaign.sentCount,
          },
        },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      return NextResponse.json({ error: 'Campagne introuvable ou déjà supprimée.' }, { status: 404 });
    }
    throw error;
  }
  return NextResponse.json({ ok: true, deletedId: id, previousStatus: campaign.status });
}
