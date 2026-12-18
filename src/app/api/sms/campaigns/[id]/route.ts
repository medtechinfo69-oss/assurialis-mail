import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;

  try {
    const campaign = await prisma.smsCampaign.findUnique({ where: { id }, select: { id: true, name: true, status: true } });
    if (!campaign) return NextResponse.json({ error: 'Campagne introuvable.' }, { status: 404 });

    const processing = await prisma.smsMessage.count({ where: { campaignId: id, status: 'PROCESSING' } });
    if (campaign.status === 'SENDING' || processing > 0) {
      return NextResponse.json({ error: 'Impossible de supprimer une campagne en cours d’envoi. Réessayez lorsqu’elle est terminée.' }, { status: 409 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.smsCampaign.delete({ where: { id } });
      await tx.activityLog.create({
        data: { actor: user.email, action: 'sms.campaign.deleted', entity: 'SmsCampaign', entityId: id, metadata: { name: campaign.name } },
      });
    });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Impossible de supprimer la campagne SMS.' }, { status: 500 });
  }
}
