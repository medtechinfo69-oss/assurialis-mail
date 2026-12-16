import { del, head, put } from '@vercel/blob';
import { prisma } from '@/lib/prisma';

export type ImportStorageMode = 'vercel-blob' | 'postgres-encrypted';

/** 2 MiB slice keeps every serverless request safely under Vercel's 4.5 MB limit. */
export const IMPORT_BLOB_PART_BYTES = 2 * 1024 * 1024;
export const IMPORT_BLOB_MAX_PARTS = 32;
export const IMPORT_DB_URL_PREFIX = 'db://import-blob/';

export function hasVercelBlobToken(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export function getImportStorageMode(): ImportStorageMode {
  return hasVercelBlobToken() ? 'vercel-blob' : 'postgres-encrypted';
}

export function isDbBlobUrl(url: string | null | undefined): boolean {
  return Boolean(url && url.startsWith(IMPORT_DB_URL_PREFIX));
}

export function splitBufferIntoParts(buffer: Buffer, partSize = IMPORT_BLOB_PART_BYTES): Buffer[] {
  if (buffer.length === 0) return [Buffer.alloc(0)];
  const parts: Buffer[] = [];
  for (let offset = 0; offset < buffer.length; offset += partSize) {
    parts.push(buffer.subarray(offset, Math.min(buffer.length, offset + partSize)));
  }
  return parts;
}

export async function writeEncryptedBlobPart({
  path,
  partIndex,
  ownerId,
  data,
}: {
  path: string;
  partIndex: number;
  ownerId: string;
  data: Buffer;
}) {
  const bytes = new Uint8Array(data);
  await prisma.importBlobPart.upsert({
    where: { path_partIndex: { path, partIndex } },
    update: { data: bytes, size: data.length, ownerId },
    create: { path, partIndex, ownerId, size: data.length, data: bytes },
  });
}

export async function writeEncryptedBlob(path: string, buffer: Buffer, ownerId: string) {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (token) {
    const result = await put(path, buffer, {
      access: 'public',
      token,
      contentType: 'application/octet-stream',
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
    });
    return { url: result.url, size: buffer.length, mode: 'vercel-blob' as ImportStorageMode };
  }

  const parts = splitBufferIntoParts(buffer);
  await prisma.$transaction(async (tx) => {
    await tx.importBlobPart.deleteMany({ where: { path } });
    await tx.importBlobPart.createMany({
      data: parts.map((chunk, index) => ({
        path,
        partIndex: index,
        ownerId,
        size: chunk.length,
        data: new Uint8Array(chunk),
      })),
    });
  });

  return {
    url: `${IMPORT_DB_URL_PREFIX}${path}`,
    size: buffer.length,
    mode: 'postgres-encrypted' as ImportStorageMode,
  };
}

export async function getDbBlobTotalSize(path: string): Promise<{ totalSize: number; partCount: number }> {
  const agg = await prisma.importBlobPart.aggregate({
    where: { path },
    _sum: { size: true },
    _count: { id: true },
  });
  return { totalSize: agg._sum.size ?? 0, partCount: agg._count.id ?? 0 };
}

export async function readEncryptedBlob(path: string, knownUrl?: string | null): Promise<Buffer> {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (token && !isDbBlobUrl(knownUrl)) {
    try {
      const metadata = await head(path, { token });
      const response = await fetch(metadata.url, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Impossible de lire le fichier Blob (${response.status}).`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      // Fallback to PostgreSQL storage if this object was stored in DB before switching modes.
      const dbCount = await prisma.importBlobPart.count({ where: { path } });
      if (!dbCount) throw error;
    }
  }

  const parts = await prisma.importBlobPart.findMany({
    where: { path },
    orderBy: { partIndex: 'asc' },
    select: { data: true },
  });
  if (!parts.length) {
    throw new Error('Le fichier chiffré est introuvable dans le stockage.');
  }
  return Buffer.concat(parts.map((part) => Buffer.from(part.data)));
}

export async function deleteEncryptedBlobs(paths: string[]) {
  const unique = Array.from(new Set(paths.filter(Boolean)));
  if (!unique.length) return;

  await prisma.importBlobPart.deleteMany({ where: { path: { in: unique } } });

  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (token) {
    await del(unique, { token }).catch((error) => {
      console.warn('Vercel Blob cleanup deferred:', error instanceof Error ? error.message : error);
    });
  }
}
