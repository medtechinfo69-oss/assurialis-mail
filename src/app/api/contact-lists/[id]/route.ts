import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const list = await prisma.contactList.findUnique({ where: { id }, select: { id: true } });
  if (!list) return NextResponse.json({ error: 'Liste introuvable.' }, { status: 404 });
  const activeCampaigns = await prisma.campaign.findMany({
    where: { status: { in: ['SCHEDULED', 'SENDING', 'PAUSED'] } },
    select: { audience: true },
  });
  const inUse = activeCampaigns.some(({ audience }) => Boolean(
    audience && typeof audience === 'object' && !Array.isArray(audience) &&
    (audience as Record<string, unknown>).type === 'list' && (audience as Record<string, unknown>).listId === id,
  ));
  if (inUse) return NextResponse.json({ error: 'Cette liste est utilisée par une campagne active ; mettez la campagne en pause/annulez-la avant de supprimer la liste.' }, { status: 409 });
  await prisma.contactList.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
