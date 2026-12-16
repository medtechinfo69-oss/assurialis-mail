import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { searchParams } = request.nextUrl;
  const entity = searchParams.get('entity')?.trim() || '';
  const search = searchParams.get('search')?.trim() || '';

  const logs = await prisma.activityLog.findMany({
    where: {
      ...(entity && entity !== 'ALL' ? { entity } : {}),
      ...(search
        ? {
            OR: [
              { action: { contains: search, mode: 'insensitive' } },
              { actor: { contains: search, mode: 'insensitive' } },
              { entity: { contains: search, mode: 'insensitive' } },
              { entityId: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 120,
    select: { id: true, actor: true, action: true, entity: true, entityId: true, metadata: true, createdAt: true },
  });
  return NextResponse.json({ logs }, { headers: { 'Cache-Control': 'private, no-store' } });
}
