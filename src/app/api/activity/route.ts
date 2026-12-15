import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const logs = await prisma.activityLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 80,
    select: { id: true, actor: true, action: true, entity: true, entityId: true, metadata: true, createdAt: true },
  });
  return NextResponse.json({ logs });
}
