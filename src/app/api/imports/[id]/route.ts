import { ImportStatus } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { cleanupImportBlobs } from '@/lib/import/worker';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const job = await prisma.importJob.findFirst({ where: { id: id, ownerId: user.id } });
  if (!job) return NextResponse.json({ error: 'Import introuvable.' }, { status: 404 });
  return NextResponse.json({
    job: {
      id: job.id,
      originalName: job.originalName,
      status: job.status,
      totalRows: job.totalRows,
      processedRows: job.processedRows,
      totalChunks: job.totalChunks,
      importedCount: job.importedCount,
      duplicateCount: job.duplicateCount,
      invalidCount: job.invalidCount,
      skippedCount: job.skippedCount,
      flaggedCount: job.flaggedCount,
      errorMessage: job.errorMessage,
      createdAt: job.createdAt,
      completedAt: job.completedAt,
      progress: job.totalRows ? Math.min(100, Math.round(job.processedRows / job.totalRows * 100)) : job.status === 'COMPLETED' ? 100 : 0,
    },
  });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const job = await prisma.importJob.findFirst({ where: { id: id, ownerId: user.id }, select: { id: true, status: true, sourcePath: true } });
  if (!job) return NextResponse.json({ error: 'Import introuvable.' }, { status: 404 });
  if (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED') {
    await cleanupImportBlobs(job.id, job.sourcePath).catch((error) => console.warn('Completed import cleanup deferred:', error));
    await prisma.importJob.delete({ where: { id: job.id } });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'import.deleted', entity: 'ImportJob', entityId: job.id, metadata: { status: job.status } },
    });
    return NextResponse.json({ ok: true, deleted: true, importedContactsRetained: true });
  }
  await prisma.importJob.update({ where: { id: job.id }, data: { status: ImportStatus.CANCELLED } });
  await cleanupImportBlobs(job.id, job.sourcePath).catch((error) => console.warn('Cancelled import cleanup deferred:', error));
  return NextResponse.json({ ok: true, cancelled: true });
}
