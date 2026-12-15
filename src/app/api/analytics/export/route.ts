import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from '@e965/xlsx';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { csvEscape } from '@/lib/contacts';
import {
  buildContactEngagementRows,
  buildTopLinks,
  computeKpis,
  type RawDelivery,
  type RawEvent,
} from '@/lib/analytics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = request.nextUrl.searchParams;
  const campaignId = params.get('campaignId')?.trim() || '';
  const format = params.get('format') === 'csv' ? 'csv' : 'xlsx';
  const excludeMachineOpens = params.get('excludeMachineOpens') === 'true';

  const campaign = campaignId
    ? await prisma.campaign.findUnique({ where: { id: campaignId }, select: { id: true, name: true } })
    : null;
  if (campaignId && !campaign) {
    return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });
  }

  const where = campaign ? { campaignId: campaign.id } : {};
  const [deliveriesRaw, eventsRaw] = await Promise.all([
    prisma.campaignDelivery.findMany({
      where,
      take: 25_000,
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
      where,
      take: 50_000,
      orderBy: { occurredAt: 'desc' },
      select: { id: true, campaignId: true, deliveryId: true, type: true, url: true, metadata: true, occurredAt: true },
    }),
  ]);

  const deliveries: RawDelivery[] = deliveriesRaw.map((row) => ({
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
  const events: RawEvent[] = eventsRaw.map((row) => ({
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

  const kpis = computeKpis(deliveries, events, excludeMachineOpens);
  const topLinks = buildTopLinks(events);
  const contactRows = buildContactEngagementRows(deliveries, events);

  const scopeLabel = campaign ? campaign.name : 'Toutes les campagnes';
  const date = new Date().toISOString().slice(0, 10);
  const safeSlug = campaign
    ? campaign.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50)
    : 'global';

  const summaryRows: unknown[][] = [
    ['Indicateur', 'Valeur'],
    ['Périmètre', scopeLabel],
    ['Date d’export', new Date().toISOString()],
    ['Ouvertures automatiques (MPP/proxys) exclues', excludeMachineOpens ? 'Oui' : 'Non'],
    ['Destinataires', kpis.totalRecipients],
    ['Envoyés (acceptés SMTP)', kpis.sent],
    ['Livrés', kpis.delivered],
    ['Taux de livraison (%)', kpis.deliveryRate],
    ['Ouvertures uniques', kpis.uniqueOpens],
    ['Ouvertures totales', kpis.opensTotal],
    ['Ouvertures automatiques détectées', kpis.machineOpensTotal],
    ['Taux d’ouverture (%)', kpis.openRate],
    ['Taux d’ouverture humain (%)', kpis.humanOpenRate],
    ['Clics uniques', kpis.uniqueClicks],
    ['Clics totaux', kpis.clicksTotal],
    ['Taux de clic (%)', kpis.clickRate],
    ['CTOR (%)', kpis.ctor],
    ['Rebonds', kpis.bounced],
    ['Taux de rebond (%)', kpis.bounceRate],
    ['Désinscriptions', kpis.unsubscribed],
    ['Taux de désinscription (%)', kpis.unsubscribeRate],
    ['Plaintes spam', kpis.complained],
    ['Taux de plainte (%)', kpis.complaintRate],
    ['Échecs SMTP', kpis.failed],
  ];

  const linkRows: unknown[][] = [
    ['URL', 'Bloc', 'Clics totaux', 'Clics uniques', 'Part des clics (%)'],
    ...topLinks.map((link) => [link.url, link.blockId ?? '', link.clicks, link.uniqueClicks, link.sharePercent]),
  ];

  const contactMatrix: unknown[][] = [
    ['Campagne', 'Email', 'Nom', 'Statut envoi', 'Statut contact', 'Score engagement', 'Ouvertures humaines', 'Ouvertures auto (MPP)', 'Clics', 'Première ouverture', 'Dernier clic'],
    ...contactRows.map((row) => [
      row.campaignName,
      row.email,
      row.fullName,
      row.deliveryStatus,
      row.contactStatus,
      row.engagementScore,
      row.humanOpenCount,
      row.machineOpenCount,
      row.clickCount,
      row.firstOpenedAt ?? '',
      row.lastClickedAt ?? '',
    ]),
  ];

  if (format === 'csv') {
    const csvLines = [
      ...summaryRows,
      [],
      ['--- LIENS CLIQUÉS ---'],
      ...linkRows,
      [],
      ['--- ENGAGEMENT PAR CONTACT ---'],
      ...contactMatrix,
    ];
    const csv = csvLines.map((row) => row.map(csvEscape).join(',')).join('\r\n');
    return new NextResponse(`\uFEFF${csv}`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="assurialis-analytics-${safeSlug}-${date}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const workbook = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 42 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(workbook, wsSummary, 'Synthèse');

  const wsLinks = XLSX.utils.aoa_to_sheet(linkRows);
  wsLinks['!cols'] = [{ wch: 52 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(workbook, wsLinks, 'Liens cliqués');

  const wsContacts = XLSX.utils.aoa_to_sheet(contactMatrix);
  wsContacts['!cols'] = [{ wch: 24 }, { wch: 30 }, { wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 18 }, { wch: 18 }, { wch: 10 }, { wch: 22 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(workbook, wsContacts, 'Contacts');

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const body = new Uint8Array(buffer.byteLength);
  body.set(buffer);
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="assurialis-analytics-${safeSlug}-${date}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
