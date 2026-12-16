import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { getImportStorageMode } from '@/lib/import/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  try {
    const appOrigin = (process.env.APP_URL?.trim() || 'https://assurialis-mail.vercel.app').replace(/\/$/, '');
    const webhookConfigured = Boolean(process.env.MAIL_WEBHOOK_SECRET && process.env.MAIL_WEBHOOK_SECRET.length >= 32);
    const storageMode = getImportStorageMode();

    const [
      webhookCounts,
      recentWebhookEvents,
      lastWebhookCheckLog,
      assetAgg,
      blobPartAgg,
      importStatusCounts,
      recentImports,
      lastStorageCheckLog,
      totals,
    ] = await Promise.all([
      prisma.campaignEvent.groupBy({
        by: ['type'],
        where: { source: 'smtp-webhook' },
        _count: { id: true },
      }),
      prisma.campaignEvent.findMany({
        where: { source: 'smtp-webhook' },
        orderBy: { occurredAt: 'desc' },
        take: 5,
        select: {
          id: true,
          type: true,
          occurredAt: true,
          metadata: true,
          campaign: { select: { name: true } },
          delivery: { select: { contact: { select: { email: true } } } },
        },
      }),
      prisma.activityLog.findFirst({
        where: { action: 'settings.webhook_verified' },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
      prisma.uploadedAsset.aggregate({
        _count: { id: true },
        _sum: { size: true },
      }),
      prisma.importBlobPart.aggregate({
        _count: { id: true },
        _sum: { size: true },
      }),
      prisma.importJob.groupBy({
        by: ['status'],
        _count: { id: true },
      }),
      prisma.importJob.findMany({
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: {
          id: true,
          originalName: true,
          status: true,
          totalRows: true,
          importedCount: true,
          createdAt: true,
        },
      }),
      prisma.activityLog.findFirst({
        where: { action: 'settings.storage_verified' },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, metadata: true },
      }),
      Promise.all([
        prisma.contact.count(),
        prisma.contact.count({ where: { status: 'ACTIVE' } }),
        prisma.contact.count({ where: { status: 'BOUNCED' } }),
        prisma.contact.count({ where: { status: 'COMPLAINED' } }),
        prisma.campaign.count(),
      ]),
    ]);

    const eventMap: Record<string, number> = {};
    for (const row of webhookCounts) eventMap[row.type] = row._count.id;
    const delivered = eventMap.DELIVERED ?? 0;
    const bounced = eventMap.BOUNCED ?? 0;
    const complained = eventMap.COMPLAINED ?? 0;

    const importMap: Record<string, number> = {};
    let totalImportJobs = 0;
    for (const row of importStatusCounts) {
      importMap[row.status] = row._count.id;
      totalImportJobs += row._count.id;
    }

    return NextResponse.json(
      {
        checkedAt: new Date().toISOString(),
        webhook: {
          configured: webhookConfigured,
          endpointUrl: `${appOrigin}/api/webhooks/mail`,
          totalEvents: delivered + bounced + complained,
          delivered,
          bounced,
          complained,
          lastEventAt: recentWebhookEvents[0]?.occurredAt.toISOString() ?? null,
          lastVerifiedAt: lastWebhookCheckLog?.createdAt.toISOString() ?? null,
          recentEvents: recentWebhookEvents.map((ev) => ({
            id: ev.id,
            type: ev.type,
            email: ev.delivery.contact.email,
            campaignName: ev.campaign.name,
            reason:
              ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata) && 'reason' in ev.metadata
                ? String((ev.metadata as { reason?: unknown }).reason ?? '')
                : null,
            occurredAt: ev.occurredAt.toISOString(),
          })),
        },
        storage: {
          ready: true,
          mode: storageMode,
          activeAssets: assetAgg._count.id ?? 0,
          storedAssetBytes: assetAgg._sum.size ?? 0,
          blobParts: blobPartAgg._count.id ?? 0,
          blobPartBytes: blobPartAgg._sum.size ?? 0,
          totalImportJobs,
          completedImportJobs: importMap.COMPLETED ?? 0,
          activeImportJobs: (importMap.QUEUED ?? 0) + (importMap.PREPARING ?? 0) + (importMap.PROCESSING ?? 0),
          failedImportJobs: importMap.FAILED ?? 0,
          lastVerifiedAt: lastStorageCheckLog?.createdAt.toISOString() ?? null,
          recentImports: recentImports.map((job) => ({
            id: job.id,
            originalName: job.originalName,
            status: job.status,
            totalRows: job.totalRows,
            importedCount: job.importedCount,
            createdAt: job.createdAt.toISOString(),
          })),
        },
        realtimeTotals: {
          contacts: totals[0],
          activeContacts: totals[1],
          bouncedContacts: totals[2],
          complainedContacts: totals[3],
          campaigns: totals[4],
        },
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    console.error('Settings diagnostics load failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json(
      { error: 'Impossible de charger les diagnostics en temps réel.' },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
}
