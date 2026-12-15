import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

const filterSchema = z.object({
  q: z.string().max(120).optional().default(''),
  status: z.enum(['ALL', 'ACTIVE', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED']).optional().default('ALL'),
  tag: z.string().max(64).optional().default(''),
  listId: z.string().max(128).optional().default(''),
});

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  return NextResponse.json({ segments: await prisma.savedSegment.findMany({ orderBy: { updatedAt: 'desc' } }) });
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = z.object({ name: z.string().trim().min(1).max(120), filters: filterSchema }).safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Segment invalide.' }, { status: 422 });
  try {
    const segment = await prisma.savedSegment.create({ data: { name: parsed.data.name, filters: parsed.data.filters } });
    return NextResponse.json({ segment }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Un segment porte déjà ce nom.' }, { status: 409 });
  }
}
