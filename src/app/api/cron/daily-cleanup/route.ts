import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasCronAuthorization } from '@/lib/cron-auth';
import { deleteEncryptedBlobs } from '@/lib/import/storage';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET(request: Request) {
  if (!hasCronAuthorization(request)) return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const staleJobs = await prisma.importJob.findMany({
    where: { updatedAt: { lt: cutoff }, status: { in: ['QUEUED', 'PREPARING', 'PROCESSING', 'FAILED', 'CANCELLED'] } },
    select: { id: true, sourcePath: true, status: true },
    take: 250,
    orderBy: { updatedAt: 'asc' },
  });
  let cleanedJobs = 0;
  for (const job of staleJobs) {
    if (job.status === 'QUEUED' || job.status === 'PREPARING' || job.status === 'PROCESSING') {
      const failed = await prisma.importJob.updateMany({
        where: { id: job.id, status: { in: ['QUEUED', 'PREPARING', 'PROCESSING'] }, updatedAt: { lt: cutoff } },
        data: { status: 'FAILED', errorMessage: 'Import expiré après 7 jours sans activité.' },
      });
      if (!failed.count) continue;
    }
    const chunks = await prisma.importChunk.findMany({ where: { jobId: job.id }, select: { chunkPath: true } });
    const paths = Array.from(new Set([job.sourcePath, ...chunks.map((chunk) => chunk.chunkPath)]));
    try {
      if (paths.length) await deleteEncryptedBlobs(paths);
      await prisma.uploadedAsset.deleteMany({ where: { path: job.sourcePath } });
      cleanedJobs += 1;
    } catch (error) {
      console.warn(`Cleanup deferred for import ${job.id}:`, error instanceof Error ? error.message : error);
    }
  }

  const orphanAssets = await prisma.uploadedAsset.findMany({ where: { createdAt: { lt: cutoff }, NOT: { path: { startsWith: 'campaign-assets/' } } }, take: 250, orderBy: { createdAt: 'asc' } });
  let deletedOrphans = 0;
  for (const asset of orphanAssets) {
    const jobExists = await prisma.importJob.findFirst({ where: { sourcePath: asset.path }, select: { id: true } });
    if (jobExists) continue;
    try {
      await deleteEncryptedBlobs([asset.path]);
      await prisma.uploadedAsset.delete({ where: { id: asset.id } });
      deletedOrphans += 1;
    } catch (error) {
      console.warn('Orphan asset cleanup deferred:', error instanceof Error ? error.message : error);
    }
  }

  const staleParts = await prisma.importBlobPart.deleteMany({ where: { createdAt: { lt: cutoff }, NOT: { path: { startsWith: 'campaign-assets/' } } } });
  return NextResponse.json({
    ok: true,
    scanned: staleJobs.length,
    cleanedJobs,
    deletedOrphans,
    deletedStaleParts: staleParts.count,
  });
}
