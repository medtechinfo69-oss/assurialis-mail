import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { buildDomainView, refreshSendingDomain } from '@/lib/domain-service';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    const domain = await prisma.sendingDomain.findUnique({ where: { id: id } });
    if (!domain) return NextResponse.json({ error: 'Domaine introuvable.' }, { status: 404 });
    await refreshSendingDomain(domain, true);
    const refreshed = await prisma.sendingDomain.findUniqueOrThrow({ where: { id: domain.id } });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'sending-domain.dns-checked', entity: 'SendingDomain', entityId: domain.id } });
    return NextResponse.json({ domain: buildDomainView(refreshed) });
  } catch (error) {
    console.error('Domain check failed:', error);
    return NextResponse.json({ error: 'La vérification n’a pas abouti. Vérifiez la configuration SES et réessayez.' }, { status: 502 });
  }
}
