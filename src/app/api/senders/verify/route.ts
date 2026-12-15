import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i) });

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Le lien de confirmation est invalide ou expiré.' }, { status: 400 });
  const hash = createHash('sha256').update(parsed.data.token).digest('hex');
  const now = new Date();
  const result = await prisma.senderIdentity.updateMany({
    where: { verificationTokenHash: hash, status: 'PENDING_EMAIL', verificationExpiresAt: { gt: now } },
    data: {
      status: 'VERIFIED',
      emailVerifiedAt: now,
      verificationTokenHash: null,
      verificationExpiresAt: null,
    },
  });
  if (!result.count) return NextResponse.json({ error: 'Le lien de confirmation est invalide, déjà utilisé ou expiré.' }, { status: 400 });
  return NextResponse.json({ ok: true, message: 'Adresse expéditeur confirmée.' });
}
