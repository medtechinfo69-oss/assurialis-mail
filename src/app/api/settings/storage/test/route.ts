import { randomBytes, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireUser, unauthorized } from '@/lib/api';
import {
  deleteEncryptedBlobs,
  getImportStorageMode,
  readEncryptedBlob,
  writeEncryptedBlob,
} from '@/lib/import/storage';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const startedAt = Date.now();
  const mode = getImportStorageMode();
  const probePath = `imports/selftest-${randomUUID()}.enc`;
  const payload = randomBytes(128);

  try {
    const written = await writeEncryptedBlob(probePath, payload, user.id);
    const readBack = await readEncryptedBlob(probePath, written.url);
    const intact = readBack.length === payload.length && readBack.equals(payload);
    await deleteEncryptedBlobs([probePath]);

    if (!intact) {
      return NextResponse.json(
        { ok: false, error: 'Le contrôle d’intégrité lecture/écriture a échoué.' },
        { status: 500 },
      );
    }

    const latencyMs = Date.now() - startedAt;
    const verifiedAt = new Date().toISOString();
    await prisma.activityLog
      .create({
        data: {
          actor: user.email,
          action: 'settings.storage_verified',
          entity: 'ImportStorage',
          entityId: mode,
          metadata: { mode, latencyMs, bytesVerified: payload.length },
        },
      })
      .catch(() => {});

    return NextResponse.json(
      {
        ok: true,
        mode,
        bytesVerified: payload.length,
        latencyMs,
        verifiedAt,
        cleanedUp: true,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    await deleteEncryptedBlobs([probePath]).catch(() => {});
    console.error('Storage self-test failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : 'Échec du test de stockage.' },
      { status: 500 },
    );
  }
}
