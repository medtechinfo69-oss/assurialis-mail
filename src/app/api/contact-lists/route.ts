import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const lists = await prisma.contactList.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { members: true } } } });
  return NextResponse.json({ lists: lists.map(({ _count, ...list }) => ({ ...list, contactCount: _count.members })) });
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = z.object({ name: z.string().trim().min(1).max(120), description: z.string().trim().max(500).optional() }).safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Nom de liste invalide.' }, { status: 422 });
  try {
    const list = await prisma.contactList.create({ data: parsed.data });
    return NextResponse.json({ list }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Une liste porte déjà ce nom.' }, { status: 409 });
  }
}
