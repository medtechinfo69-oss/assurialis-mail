import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import {
  buildBreakdowns,
  buildContactEngagementRows,
  buildFunnel,
  buildHeatmap,
  buildTimeSeries,
  buildTopLinks,
  computeKpis,
  computeTrends,
  filterContactRows,
  type AnalyticsContactFilter,
  type RawDelivery,
  type RawEvent,
} from '@/lib/analytics';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const VALID_FILTERS = new Set<AnalyticsContactFilter>([
  'all', 'opened', 'clicked', 'opened_not_clicked', 'not_opened', 'hot_leads', 'bounced', 'unsubscribed', 'complained',
]);

function mapDeliveries(
  rows: Array<{
    id: string;
    campaignId: string;
    campaign: { name: string };
    contactId: string;
    contact: { email: string; prenom: string; nom: string; status: string; engagementScore: number };
    status: string;
    sentAt: Date | null;
    deliveredAt: Date | null;
    firstOpenedAt: Date | null;
    lastOpenedAt: Date | null;
    openCount: number;
    firstClickedAt: Date | null;
    lastClickedAt: Date | null;
    clickCount: number;
  }>,
): RawDelivery[] {
  return rows.map((row) => ({
    id: row.id,
    campaignId: row.campaignId,
    campaignName: row.campaign.name,
    contactId: row.contactId,
    email: row.contact.email,
    prenom: row.contact.prenom,
    nom: row.contact.nom,
    contactStatus: row.contact.status,
    engagementScore: row.contact.engagementScore,
    status: row.status,
    sentAt: row.sentAt,
    deliveredAt: row.deliveredAt,
    firstOpenedAt: row.firstOpenedAt,
    lastOpenedAt: row.lastOpenedAt,
    openCount: row.openCount,
    firstClickedAt: row.firstClickedAt,
    lastClickedAt: row.lastClickedAt,
    clickCount: row.clickCount,
  }));
}

function mapEvents(
  rows: Array<{
    id: string;
    campaignId: string;
    deliveryId: string;
    type: RawEvent['type'];
    url: string | null;
    metadata: unknown;
    occurredAt: Date;
  }>,
): RawEvent[] {
  return rows.map((row) => ({
    id: row.id,
    campaignId: row.campaignId,
    deliveryId: row.deliveryId,
    type: row.type,
    url: row.url,
    metadata: row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? row.metadata as Record<string, unknown>
      : null,
    occurredAt: row.occurredAt,
  }));
}

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = request.nextUrl.searchParams;
  const campaignId = params.get('campaignId')?.trim() || '';
  const daysParam = params.get('days') || '90';
  const days = daysParam === 'all' ? null : Math.max(7, Math.min(365, Number(daysParam) || 90));
  const excludeMachineOpens = params.get('excludeMachineOpens') === 'true';
  const rawFilter = (params.get('filter') || 'all') as AnalyticsContactFilter;
  const filter: AnalyticsContactFilter = VALID_FILTERS.has(rawFilter) ? rawFilter : 'all';
  const q = (params.get('q') || '').trim();
  const page = Math.max(1, Number(params.get('page') || '1') || 1);
  const pageSize = Math.min(100, Math.max(10, Number(params.get('pageSize') || '20') || 20));

  try {
    const campaigns = await prisma.campaign.findMany({
      orderBy: [{ startedAt: 'desc' }, { updatedAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        name: true,
        subject: true,
        preheader: true,
        status: true,
        totalRecipients: true,
        sentCount: true,
        startedAt: true,
        completedAt: true,
        createdAt: true,
        content: true,
      },
    });

    const selectedCampaign = campaignId ? campaigns.find((c) => c.id === campaignId) ?? null : null;
    if (campaignId && !selectedCampaign) {
      return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });
    }

    const since = days && !selectedCampaign ? new Date(Date.now() - days * 86_400_000) : null;
    const deliveryWhere = selectedCampaign
      ? { campaignId: selectedCampaign.id }
      : (since ? { createdAt: { gte: since } } : {});
    const eventWhere = selectedCampaign
      ? { campaignId: selectedCampaign.id }
      : (since ? { occurredAt: { gte: since } } : {});

    const [deliveriesRaw, eventsRaw] = await Promise.all([
      prisma.campaignDelivery.findMany({
        where: deliveryWhere,
        take: 10_000,
        orderBy: [{ lastClickedAt: 'desc' }, { lastOpenedAt: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          campaignId: true,
          campaign: { select: { name: true } },
          contactId: true,
          contact: { select: { email: true, prenom: true, nom: true, status: true, engagementScore: true } },
          status: true,
          sentAt: true,
          deliveredAt: true,
          firstOpenedAt: true,
          lastOpenedAt: true,
          openCount: true,
          firstClickedAt: true,
          lastClickedAt: true,
          clickCount: true,
        },
      }),
      prisma.campaignEvent.findMany({
        where: eventWhere,
        take: 30_000,
        orderBy: { occurredAt: 'desc' },
        select: {
          id: true,
          campaignId: true,
          deliveryId: true,
          type: true,
          url: true,
          metadata: true,
          occurredAt: true,
        },
      }),
    ]);

    const deliveries = mapDeliveries(deliveriesRaw);
    const events = mapEvents(eventsRaw);
    const kpis = computeKpis(deliveries, events, excludeMachineOpens);

    // Compare selected campaign against previous sent campaign (or previous time window for global overview).
    let comparisonLabel: string | null = null;
    let previousKpis: ReturnType<typeof computeKpis> | null = null;
    if (selectedCampaign) {
      const sentCampaigns = campaigns.filter((c) => c.sentCount > 0 || c.startedAt !== null);
      const idx = sentCampaigns.findIndex((c) => c.id === selectedCampaign.id);
      const prev = idx >= 0 ? sentCampaigns[idx + 1] : null;
      if (prev) {
        comparisonLabel = `vs « ${prev.name} »`;
        const [prevDeliveries, prevEvents] = await Promise.all([
          prisma.campaignDelivery.findMany({
            where: { campaignId: prev.id },
            take: 10_000,
            select: {
              id: true, campaignId: true, campaign: { select: { name: true } },
              contactId: true, contact: { select: { email: true, prenom: true, nom: true, status: true, engagementScore: true } },
              status: true, sentAt: true, deliveredAt: true, firstOpenedAt: true, lastOpenedAt: true,
              openCount: true, firstClickedAt: true, lastClickedAt: true, clickCount: true,
            },
          }),
          prisma.campaignEvent.findMany({
            where: { campaignId: prev.id },
            take: 20_000,
            select: { id: true, campaignId: true, deliveryId: true, type: true, url: true, metadata: true, occurredAt: true },
          }),
        ]);
        previousKpis = computeKpis(mapDeliveries(prevDeliveries), mapEvents(prevEvents), excludeMachineOpens);
      }
    } else if (since && days) {
      const prevStart = new Date(since.getTime() - days * 86_400_000);
      const [prevDeliveries, prevEvents] = await Promise.all([
        prisma.campaignDelivery.findMany({
          where: { createdAt: { gte: prevStart, lt: since } },
          take: 10_000,
          select: {
            id: true, campaignId: true, campaign: { select: { name: true } },
            contactId: true, contact: { select: { email: true, prenom: true, nom: true, status: true, engagementScore: true } },
            status: true, sentAt: true, deliveredAt: true, firstOpenedAt: true, lastOpenedAt: true,
            openCount: true, firstClickedAt: true, lastClickedAt: true, clickCount: true,
          },
        }),
        prisma.campaignEvent.findMany({
          where: { occurredAt: { gte: prevStart, lt: since } },
          take: 20_000,
          select: { id: true, campaignId: true, deliveryId: true, type: true, url: true, metadata: true, occurredAt: true },
        }),
      ]);
      if (prevDeliveries.length > 0) {
        comparisonLabel = `vs ${days} j précédents`;
        previousKpis = computeKpis(mapDeliveries(prevDeliveries), mapEvents(prevEvents), excludeMachineOpens);
      }
    }

    const trends = computeTrends(kpis, previousKpis);
    const funnel = buildFunnel(kpis);
    const timeSeries = buildTimeSeries(events, excludeMachineOpens);
    const heatmap = buildHeatmap(events, excludeMachineOpens);
    const breakdowns = buildBreakdowns(events, excludeMachineOpens);
    const topLinks = buildTopLinks(events);
    const allContactRows = buildContactEngagementRows(deliveries, events);
    const filteredContacts = filterContactRows(allContactRows, filter, q, excludeMachineOpens);
    const totalFiltered = filteredContacts.length;
    const pagedContacts = filteredContacts.slice((page - 1) * pageSize, page * pageSize);

    // Filter counts for UI badges
    const filterCounts: Record<AnalyticsContactFilter, number> = {
      all: allContactRows.length,
      opened: filterContactRows(allContactRows, 'opened', '', excludeMachineOpens).length,
      clicked: filterContactRows(allContactRows, 'clicked', '', excludeMachineOpens).length,
      opened_not_clicked: filterContactRows(allContactRows, 'opened_not_clicked', '', excludeMachineOpens).length,
      not_opened: filterContactRows(allContactRows, 'not_opened', '', excludeMachineOpens).length,
      hot_leads: filterContactRows(allContactRows, 'hot_leads', '', excludeMachineOpens).length,
      bounced: filterContactRows(allContactRows, 'bounced', '', excludeMachineOpens).length,
      unsubscribed: filterContactRows(allContactRows, 'unsubscribed', '', excludeMachineOpens).length,
      complained: filterContactRows(allContactRows, 'complained', '', excludeMachineOpens).length,
    };

    // Click heatmap overlay map for selected campaign blocks
    const clickByBlock: Record<string, { clicks: number; uniqueClicks: number; url: string | null }> = {};
    if (selectedCampaign) {
      for (const link of topLinks) {
        if (link.blockId) {
          const prev = clickByBlock[link.blockId] ?? { clicks: 0, uniqueClicks: 0, url: link.url };
          clickByBlock[link.blockId] = {
            clicks: prev.clicks + link.clicks,
            uniqueClicks: prev.uniqueClicks + link.uniqueClicks,
            url: prev.url ?? link.url,
          };
        }
      }
    }

    return NextResponse.json({
      campaigns: campaigns.map((campaign) => ({
        id: campaign.id,
        name: campaign.name,
        subject: campaign.subject,
        status: campaign.status,
        totalRecipients: campaign.totalRecipients,
        sentCount: campaign.sentCount,
        startedAt: campaign.startedAt,
        completedAt: campaign.completedAt,
        createdAt: campaign.createdAt,
      })),
      selectedCampaign: selectedCampaign
        ? {
            id: selectedCampaign.id,
            name: selectedCampaign.name,
            subject: selectedCampaign.subject,
            preheader: selectedCampaign.preheader,
            status: selectedCampaign.status,
            startedAt: selectedCampaign.startedAt,
            completedAt: selectedCampaign.completedAt,
            blocks: Array.isArray(selectedCampaign.content) ? selectedCampaign.content : [],
          }
        : null,
      comparisonLabel,
      excludeMachineOpens,
      kpis,
      trends,
      funnel,
      timeSeries,
      heatmap,
      breakdowns,
      topLinks,
      clickByBlock,
      filterCounts,
      contacts: pagedContacts,
      pagination: {
        page,
        pageSize,
        total: totalFiltered,
        pages: Math.max(1, Math.ceil(totalFiltered / pageSize)),
      },
      truncated: deliveriesRaw.length >= 10_000 || eventsRaw.length >= 30_000,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Analytics load failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Impossible de charger les analyses pour le moment.' }, { status: 500 });
  }
}
