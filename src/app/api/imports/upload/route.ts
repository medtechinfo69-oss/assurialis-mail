import { NextRequest, NextResponse } from 'next/server';
import { handleUpload } from '@vercel/blob/client';
import { head } from '@vercel/blob';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import {
  getDbBlobTotalSize,
  getImportStorageMode,
  hasVercelBlobToken,
  IMPORT_BLOB_MAX_PARTS,
  IMPORT_BLOB_PART_BYTES,
  IMPORT_DB_URL_PREFIX,
  writeEncryptedBlobPart,
} from '@/lib/import/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PATH_REGEX = /^imports\/[a-zA-Z0-9_-]+\.enc$/;
const MAX_PART_UPLOAD_BYTES = 3 * 1024 * 1024;

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  return NextResponse.json(
    {
      mode: getImportStorageMode(),
      ready: true,
      partBytes: IMPORT_BLOB_PART_BYTES,
      maxParts: IMPORT_BLOB_MAX_PARTS,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get('content-type') || '';

  // Mode 1: Direct encrypted PostgreSQL chunked upload (works immediately without Vercel Blob).
  if (contentType.includes('multipart/form-data')) {
    const user = await requireUser();
    if (!user) return unauthorized();
    try {
      const form = await request.formData();
      const rawPath = String(form.get('path') ?? '').trim();
      const partIndex = Number(form.get('partIndex'));
      const totalParts = Number(form.get('totalParts'));
      const chunkFile = form.get('chunk');

      if (!PATH_REGEX.test(rawPath)) {
        return NextResponse.json({ error: 'Chemin de dépôt non autorisé.' }, { status: 400 });
      }
      if (!Number.isInteger(partIndex) || !Number.isInteger(totalParts) || partIndex < 0 || totalParts < 1 || totalParts > IMPORT_BLOB_MAX_PARTS || partIndex >= totalParts) {
        return NextResponse.json({ error: 'Index de fragment invalide.' }, { status: 400 });
      }
      if (!(chunkFile instanceof Blob) || chunkFile.size < 1 || chunkFile.size > MAX_PART_UPLOAD_BYTES) {
        return NextResponse.json({ error: 'Taille de fragment non autorisée.' }, { status: 413 });
      }

      const existingOwner = await prisma.importBlobPart.findFirst({
        where: { path: rawPath },
        select: { ownerId: true },
      });
      if (existingOwner && existingOwner.ownerId !== user.id) {
        return NextResponse.json({ error: 'Ce chemin de dépôt appartient à un autre utilisateur.' }, { status: 403 });
      }

      const buffer = Buffer.from(await chunkFile.arrayBuffer());
      await writeEncryptedBlobPart({ path: rawPath, partIndex, ownerId: user.id, data: buffer });

      const completed = partIndex === totalParts - 1;
      let totalSize = buffer.length;
      if (completed) {
        const stats = await getDbBlobTotalSize(rawPath);
        totalSize = stats.totalSize;
        if (stats.partCount !== totalParts) {
          return NextResponse.json({ error: 'Fragments incomplets détectés. Veuillez relancer l’envoi.' }, { status: 409 });
        }
        const maxSize = Number(process.env.IMPORT_MAX_FILE_BYTES ?? 52_428_800) + 28;
        if (totalSize > maxSize) {
          await prisma.importBlobPart.deleteMany({ where: { path: rawPath } });
          return NextResponse.json({ error: 'Le fichier dépasse la taille maximale autorisée.' }, { status: 413 });
        }
        await prisma.uploadedAsset.upsert({
          where: { path: rawPath },
          update: { url: `${IMPORT_DB_URL_PREFIX}${rawPath}`, size: totalSize, contentType: 'application/octet-stream', ownerId: user.id },
          create: { path: rawPath, url: `${IMPORT_DB_URL_PREFIX}${rawPath}`, size: totalSize, contentType: 'application/octet-stream', ownerId: user.id },
        });
      }

      return NextResponse.json({
        ok: true,
        mode: 'postgres-encrypted',
        pathname: rawPath,
        partIndex,
        completed,
        size: totalSize,
      });
    } catch (error) {
      console.error('Encrypted DB upload error:', error instanceof Error ? error.message : 'unknown');
      return NextResponse.json({ error: 'Impossible d’enregistrer le fragment chiffré.' }, { status: 500 });
    }
  }

  // Mode 2: Legacy Vercel Blob client upload (only when BLOB_READ_WRITE_TOKEN is configured).
  if (!hasVercelBlobToken()) {
    return NextResponse.json({ error: 'Utilisez le téléversement chiffré multipart vers /api/imports/upload.' }, { status: 400 });
  }
  try {
    const body = await request.json();
    const isTokenRequest = (body as { type?: string })?.type === 'blob.generate-client-token';
    const user = isTokenRequest ? await requireUser() : null;
    if (isTokenRequest && !user) return unauthorized();

    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname) => {
        if (!user) throw new Error('Session administrateur requise.');
        if (!PATH_REGEX.test(pathname)) throw new Error('Chemin de dépôt non autorisé.');
        return {
          allowedContentTypes: ['application/octet-stream'],
          maximumSizeInBytes: Number(process.env.IMPORT_MAX_FILE_BYTES ?? 52_428_800) + 28,
          addRandomSuffix: false,
          tokenPayload: user.id,
          cacheControlMaxAge: 60,
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const ownerId = tokenPayload;
        if (!ownerId) throw new Error('Propriétaire du fichier manquant.');
        const metadata = await head(blob.pathname, { token: process.env.BLOB_READ_WRITE_TOKEN });
        await prisma.uploadedAsset.upsert({
          where: { path: blob.pathname },
          update: { url: blob.url, size: metadata.size, contentType: blob.contentType, ownerId },
          create: { path: blob.pathname, url: blob.url, size: metadata.size, contentType: blob.contentType, ownerId },
        });
      },
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error('Blob upload token/callback error:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Impossible de préparer le téléversement.' }, { status: 400 });
  }
}
