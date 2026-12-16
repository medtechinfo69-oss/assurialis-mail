import { ImportStatus, Prisma } from '@prisma/client';
import { after, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { encryptSecret } from '@/lib/security';
import { enqueueImport } from '@/lib/qstash';
import { hasQStashConfigured } from '@/lib/campaign-queue';
import { runImportPipeline } from '@/lib/import/worker';
import { errorResponse, requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const maxDuration = 60;

const schema = z.object({
  sourcePath: z.string().min(1).max(512),
  originalName: z.string().trim().min(1).max(255),
  fileKey: z.string().min(40).max(100),
  sourceIv: z.string().min(16).max(32),
  columnMap: z.object({
    email: z.number().int().min(0).max(199),
    nom: z.number().int().min(0).max(199),
    prenom: z.number().int().min(0).max(199),
    hasHeader: z.boolean(),
  }),
  consentSource: z.string().trim().min(1).max(160),
  consentAt: z.string().datetime(),
  tagNames: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  listId: z.string().optional().nullable(),
});

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const jobs = await prisma.importJob.findMany({ where: { ownerId: user.id }, orderBy: { createdAt: 'desc' }, take: 20 });
  return NextResponse.json({ imports: jobs.map((job) => ({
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
  })) });
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const input = schema.parse(await request.json());
    if (!/\.(csv|xlsx)$/i.test(input.originalName)) return NextResponse.json({ error: 'Seuls les formats CSV et XLSX sont pris en charge.' }, { status: 422 });
    const asset = await prisma.uploadedAsset.findFirst({ where: { path: input.sourcePath, ownerId: user.id } });
    if (!asset) return NextResponse.json({ error: 'Fichier import introuvable ou téléversement non autorisé.' }, { status: 404 });
    const maxSize = Number(process.env.IMPORT_MAX_FILE_BYTES ?? 52_428_800);
    if (asset.size < 29 || asset.size > maxSize + 28) return NextResponse.json({ error: 'Taille de fichier non autorisée.' }, { status: 413 });
    if (input.listId) {
      const list = await prisma.contactList.findUnique({ where: { id: input.listId } });
      if (!list) return NextResponse.json({ error: 'La liste choisie est introuvable.' }, { status: 422 });
    }
    const job = await prisma.importJob.create({
      data: {
        ownerId: user.id,
        originalName: input.originalName,
        sourcePath: asset.path,
        sourceType: input.originalName.toLowerCase().endsWith('.csv') ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        fileSize: Math.max(0, asset.size - 28),
        sourceKeyEnc: encryptSecret(input.fileKey),
        sourceIv: input.sourceIv,
        columnMap: input.columnMap as Prisma.InputJsonValue,
        consentSource: input.consentSource,
        consentAt: new Date(input.consentAt),
        tagNames: Array.from(new Set(input.tagNames.map((tag) => tag.trim()).filter(Boolean))),
        listId: input.listId || null,
      },
    });
    if (hasQStashConfigured()) {
      try {
        await enqueueImport('/api/jobs/import/prepare', { jobId: job.id });
      } catch (error) {
        await prisma.importJob.update({ where: { id: job.id }, data: { status: ImportStatus.FAILED, errorMessage: error instanceof Error ? error.message : 'Queue indisponible.' } });
        throw error;
      }
    } else {
      after(async () => {
        await runImportPipeline(job.id);
      });
    }
    return NextResponse.json({ job: { id: job.id, status: job.status, originalName: job.originalName } }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Paramètres d’import invalides.', details: error.flatten() }, { status: 422 });
    return errorResponse(error, 'Impossible de créer l’import.');
  }
}
