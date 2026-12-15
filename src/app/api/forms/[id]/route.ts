import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  await prisma.signupForm.delete({ where: { id } }).catch(() => null);
  await prisma.activityLog.create({ data: { actor: user.email, action: 'form.deleted', entity: 'SignupForm', entityId: id } });
  return NextResponse.json({ ok: true });
}
