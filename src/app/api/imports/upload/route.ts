import { NextRequest, NextResponse } from 'next/server';
import { handleUpload } from '@vercel/blob/client';
import { head } from '@vercel/blob';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: 'BLOB_READ_WRITE_TOKEN n’est pas configuré.' }, { status: 503 });
  }
  try {
    const body = await request.json();
    const isTokenRequest = (body as { type?: string })?.type === 'blob.generate-client-token';
    // Blob completion callbacks are server-to-server and verified by handleUpload's signature check.
    // Only a browser token request requires the administrator session.
    const user = isTokenRequest ? await requireUser() : null;
    if (isTokenRequest && !user) return unauthorized();

    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname) => {
        if (!user) throw new Error('Session administrateur requise.');
        if (!/^imports\/[a-zA-Z0-9_-]+\.enc$/.test(pathname)) throw new Error('Chemin de dépôt non autorisé.');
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
