import { ImportChunkStatus, ImportStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { decryptBuffer, decryptSecret, encryptBuffer } from '@/lib/security';
import { enqueueImport } from '@/lib/qstash';
import { hasQStashConfigured } from '@/lib/campaign-queue';
import { deleteEncryptedBlobs, readEncryptedBlob, writeEncryptedBlob } from './storage';
import { parseSpreadsheetRows, mapSpreadsheetRows, splitIntoBatches, type ColumnMap, type ImportRow } from './parse';
import { validateRows } from './validate';

const CHUNK_SIZE = Math.max(100, Math.min(1000, Number(process.env.IMPORT_BATCH_SIZE ?? 1000)));

type ImportChunkRows = ImportRow[];

export async function prepareImport(jobId: string, options: { skipEnqueue?: boolean } = {}) {
  const job = await prisma.importJob.findUnique({ where: { id: jobId } });
  if (!job || job.status === 'CANCELLED' || job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'PROCESSING') return;
  if (!job.consentSource || !job.consentAt) throw new Error('Source et date du consentement requis.');
  if (job.status === 'QUEUED') {
    await prisma.importJob.updateMany({ where: { id: job.id, status: 'QUEUED' }, data: { status: ImportStatus.PREPARING } });
  }
  const asset = await prisma.uploadedAsset.findFirst({ where: { path: job.sourcePath, ownerId: job.ownerId } });
  if (!asset) throw new Error('Le fichier chiffré est introuvable dans le stockage.');

  const key = decryptSecret(job.sourceKeyEnc);
  const encryptedSource = await readEncryptedBlob(job.sourcePath, asset.url);
  const clearSource = decryptBuffer(key, encryptedSource);
  const rows = parseSpreadsheetRows(clearSource, job.originalName);
  const dataRows = mapSpreadsheetRows(rows, job.columnMap as unknown as ColumnMap);
  const chunks = splitIntoBatches(dataRows, CHUNK_SIZE);

  if (!chunks.length) {
    const completed = await prisma.importJob.updateMany({
      where: { id: job.id, status: { in: ['QUEUED', 'PREPARING'] } },
      data: { status: ImportStatus.COMPLETED, totalRows: 0, totalChunks: 0, completedAt: new Date() },
    });
    if (completed.count) await cleanupImportBlobs(job.id, job.sourcePath);
    return;
  }

  for (let index = 0; index < chunks.length; index += 1) {
    const chunkRows = chunks[index]!;
    const chunkPath = `imports/${job.id}/chunk-${index}.enc`;
    const encryptedChunk = encryptBuffer(key, Buffer.from(JSON.stringify(chunkRows), 'utf8'));
    await writeEncryptedBlob(chunkPath, encryptedChunk, job.ownerId);
    await prisma.importChunk.upsert({
      where: { jobId_index: { jobId: job.id, index } },
      update: { rowStart: chunkRows[0]?.rowNumber ?? 0, rowEnd: chunkRows.at(-1)?.rowNumber ?? 0, chunkPath, rowCount: chunkRows.length },
      create: { jobId: job.id, index, rowStart: chunkRows[0]?.rowNumber ?? 0, rowEnd: chunkRows.at(-1)?.rowNumber ?? 0, chunkPath, rowCount: chunkRows.length },
    });
  }

  const started = await prisma.importJob.updateMany({
    where: { id: job.id, status: { in: ['QUEUED', 'PREPARING'] } },
    data: { status: ImportStatus.PROCESSING, totalRows: dataRows.length, totalChunks: chunks.length },
  });
  if (started.count && !options.skipEnqueue && hasQStashConfigured()) {
    await enqueueImport('/api/jobs/import/chunk', { jobId: job.id, chunkIndex: 0 });
  }
}

export async function cleanupImportBlobs(jobId: string, sourcePath: string) {
  const chunks = await prisma.importChunk.findMany({ where: { jobId }, select: { chunkPath: true } });
  const paths = Array.from(new Set([sourcePath, ...chunks.map((chunk) => chunk.chunkPath)]));
  if (paths.length) {
    try { await deleteEncryptedBlobs(paths); }
    catch (error) { console.warn('Import storage cleanup deferred:', error instanceof Error ? error.message : error); }
  }
  await prisma.uploadedAsset.deleteMany({ where: { path: sourcePath } });
}

async function publishNextOrFinish(jobId: string, options: { skipEnqueue?: boolean } = {}) {
  const job = await prisma.importJob.findUnique({ where: { id: jobId } });
  if (!job || job.status === 'CANCELLED' || job.status === 'FAILED') return;
  const [completedCount, next] = await Promise.all([
    prisma.importChunk.count({ where: { jobId, status: 'COMPLETED' } }),
    prisma.importChunk.findFirst({ where: { jobId, status: 'PENDING' }, orderBy: { index: 'asc' }, select: { index: true } }),
  ]);
  if (job.totalChunks > 0 && completedCount >= job.totalChunks) {
    const finished = await prisma.importJob.updateMany({
      where: { id: jobId, status: { notIn: ['CANCELLED', 'FAILED', 'COMPLETED'] } },
      data: { status: ImportStatus.COMPLETED, completedAt: new Date() },
    });
    if (finished.count) {
      await prisma.activityLog.create({ data: { actor: job.ownerId, action: 'import.completed', entity: 'ImportJob', entityId: job.id, metadata: { imported: job.importedCount, duplicates: job.duplicateCount, invalid: job.invalidCount } } });
      await cleanupImportBlobs(job.id, job.sourcePath);
    }
    return;
  }
  if (next && !options.skipEnqueue && hasQStashConfigured()) {
    await enqueueImport('/api/jobs/import/chunk', { jobId, chunkIndex: next.index });
  }
}

export async function processImportChunk(jobId: string, chunkIndex: number, options: { skipEnqueue?: boolean } = {}) {
  const chunk = await prisma.importChunk.findUnique({
    where: { jobId_index: { jobId, index: chunkIndex } },
    include: { job: true },
  });
  if (!chunk) throw new Error('Lot d’import introuvable.');
  if (chunk.job.status === 'CANCELLED' || chunk.job.status === 'FAILED') return;
  if (chunk.status === 'COMPLETED') {
    await publishNextOrFinish(jobId, options);
    return;
  }

  const key = decryptSecret(chunk.job.sourceKeyEnc);
  const encryptedChunk = await readEncryptedBlob(chunk.chunkPath);
  const clearChunk = decryptBuffer(key, encryptedChunk);
  const rows = JSON.parse(clearChunk.toString('utf8')) as ImportChunkRows;
  if (!Array.isArray(rows)) throw new Error('Contenu de lot invalide.');
  const decisions = await validateRows(rows);

  const issueRows: Array<{ jobId: string; rowNumber: number; email: string | null; category: string; reason: string }> = [];
  const candidates: Array<{ row: ImportRow; email: string; mxStatus: 'VALID' | 'UNKNOWN'; roleAddress: boolean; warning?: string }> = [];
  const seen = new Set<string>();
  let invalidCount = 0;
  let duplicateCount = 0;
  let skippedCount = 0;
  let flaggedCount = 0;

  for (const decision of decisions) {
    if (decision.kind === 'SKIPPED') {
      skippedCount += 1;
      issueRows.push({ jobId, rowNumber: decision.row.rowNumber, email: decision.row.email || null, category: 'SKIPPED', reason: decision.reason });
    } else if (decision.kind === 'INVALID') {
      invalidCount += 1;
      issueRows.push({ jobId, rowNumber: decision.row.rowNumber, email: decision.row.email || null, category: 'INVALID', reason: decision.reason });
    } else if (seen.has(decision.email)) {
      duplicateCount += 1;
      issueRows.push({ jobId, rowNumber: decision.row.rowNumber, email: decision.email, category: 'DUPLICATE', reason: 'Adresse répétée dans le fichier.' });
    } else {
      seen.add(decision.email);
      candidates.push({ row: decision.row, email: decision.email, mxStatus: decision.mxStatus, roleAddress: decision.roleAddress, warning: decision.warning });
    }
  }

  await prisma.$transaction(async (tx) => {
    const currentJob = await tx.importJob.findUnique({ where: { id: jobId }, select: { status: true } });
    if (!currentJob || currentJob.status !== 'PROCESSING') return;
    const claim = await tx.importChunk.updateMany({ where: { id: chunk.id, status: ImportChunkStatus.PENDING }, data: { status: ImportChunkStatus.PROCESSING } });
    if (!claim.count) return;

    const existing = candidates.length
      ? await tx.contact.findMany({ where: { email: { in: candidates.map((item) => item.email) } }, select: { email: true } })
      : [];
    const existingSet = new Set(existing.map((contact) => contact.email));
    const newCandidates = candidates.filter((candidate) => {
      if (!existingSet.has(candidate.email)) return true;
      duplicateCount += 1;
      issueRows.push({ jobId, rowNumber: candidate.row.rowNumber, email: candidate.email, category: 'DUPLICATE', reason: 'Cette adresse existe déjà dans la base de contacts.' });
      return false;
    });

    const created = newCandidates.length
      ? await tx.contact.createManyAndReturn({
          data: newCandidates.map((candidate) => ({
            email: candidate.email,
            nom: candidate.row.nom,
            prenom: candidate.row.prenom,
            status: 'ACTIVE',
            consentSource: chunk.job.consentSource || 'Import de fichier',
            consentAt: chunk.job.consentAt,
            engagementScore: 0,
            isRoleAddress: candidate.roleAddress,
            mxStatus: candidate.mxStatus,
          })),
          select: { id: true, email: true },
          skipDuplicates: true,
        })
      : [];

    const createdSet = new Set(created.map((contact) => contact.email));
    const raced = newCandidates.filter((candidate) => !createdSet.has(candidate.email));
    duplicateCount += raced.length;
    for (const candidate of raced) issueRows.push({ jobId, rowNumber: candidate.row.rowNumber, email: candidate.email, category: 'DUPLICATE', reason: 'Adresse ajoutée par un autre traitement en même temps.' });

    const createdCandidates = newCandidates.filter((candidate) => createdSet.has(candidate.email));
    flaggedCount = createdCandidates.filter((candidate) => candidate.roleAddress || candidate.mxStatus === 'UNKNOWN').length;
    for (const candidate of createdCandidates) {
      const messages = [
        ...(candidate.roleAddress ? ['Adresse de rôle (ex. info@ ou admin@), à vérifier avant campagne.'] : []),
        ...(candidate.warning ? [candidate.warning] : []),
      ];
      if (messages.length) issueRows.push({ jobId, rowNumber: candidate.row.rowNumber, email: candidate.email, category: 'FLAGGED', reason: messages.join(' ') });
    }

    if (created.length && chunk.job.tagNames.length) {
      await tx.tag.createMany({ data: chunk.job.tagNames.map((name) => ({ name })), skipDuplicates: true });
      const tags = await tx.tag.findMany({ where: { name: { in: chunk.job.tagNames } }, select: { id: true } });
      await tx.contactTag.createMany({ data: created.flatMap((contact) => tags.map((tag) => ({ contactId: contact.id, tagId: tag.id }))), skipDuplicates: true });
    }
    if (created.length && chunk.job.listId) {
      await tx.contactListMember.createMany({ data: created.map((contact) => ({ contactId: contact.id, listId: chunk.job.listId! })), skipDuplicates: true });
    }
    if (issueRows.length) await tx.importIssue.createMany({ data: issueRows, skipDuplicates: true });

    await tx.importChunk.update({ where: { id: chunk.id }, data: {
      status: ImportChunkStatus.COMPLETED,
      imported: created.length,
      duplicates: duplicateCount,
      invalid: invalidCount,
      skipped: skippedCount,
      flagged: flaggedCount,
      completedAt: new Date(),
    } });
    await tx.importJob.update({ where: { id: jobId }, data: {
      processedRows: { increment: chunk.rowCount },
      importedCount: { increment: created.length },
      duplicateCount: { increment: duplicateCount },
      invalidCount: { increment: invalidCount },
      skippedCount: { increment: skippedCount },
      flaggedCount: { increment: flaggedCount },
    } });
  }, { timeout: 25_000, maxWait: 5_000 });

  await publishNextOrFinish(jobId, options);
}

export async function runImportPipeline(jobId: string) {
  try {
    await prepareImport(jobId, { skipEnqueue: true });
    for (let guard = 0; guard < 200; guard += 1) {
      const next = await prisma.importChunk.findFirst({
        where: { jobId, status: 'PENDING' },
        orderBy: { index: 'asc' },
        select: { index: true },
      });
      if (!next) break;
      await processImportChunk(jobId, next.index, { skipEnqueue: true });
    }
    await publishNextOrFinish(jobId, { skipEnqueue: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur lors du traitement de l’import.';
    console.error('Direct import pipeline error:', message);
    await failImport(jobId, message);
  }
}

export async function failImport(jobId: string, message: string) {
  await prisma.importJob.updateMany({
    where: { id: jobId, status: { in: ['QUEUED', 'PREPARING', 'PROCESSING'] } },
    data: { status: ImportStatus.FAILED, errorMessage: message.slice(0, 1000) },
  });
}
