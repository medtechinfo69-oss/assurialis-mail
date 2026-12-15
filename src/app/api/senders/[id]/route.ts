import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const sender = await prisma.senderIdentity.findUnique({ where: { id: id } });
  if (!sender) return NextResponse.json({ error: 'Identité expéditeur introuvable.' }, { status: 404 });
  await prisma.senderIdentity.delete({ where: { id: sender.id } });
  await prisma.activityLog.create({ data: { actor: user.email, action: 'sender-identity.deleted', entity: 'SenderIdentity', entityId: sender.id } });
  return NextResponse.json({ ok: true });
}
