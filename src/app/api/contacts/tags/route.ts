import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const tags = await prisma.tag.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { contacts: true } } } });
  return NextResponse.json({ tags: tags.map(({ _count, ...tag }) => ({ ...tag, contactCount: _count.contacts })) });
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const schema = z.object({ name: z.string().trim().min(1).max(64), color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional() });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Nom ou couleur invalide.' }, { status: 422 });
  const tag = await prisma.tag.upsert({ where: { name: parsed.data.name }, update: { color: parsed.data.color }, create: parsed.data });
  return NextResponse.json({ tag }, { status: 201 });
}
