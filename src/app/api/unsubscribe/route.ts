import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sha256Hex } from '@/lib/campaign-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function pageResponse(title: string, message: string, status = 200) {
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title} · Assurialis</title><style>body{margin:0;padding:24px;background:#f4f7fa;color:#17263c;font-family:Arial,sans-serif}.card{max-width:520px;margin:10vh auto;padding:32px;border:1px solid #e4ebf2;border-radius:16px;background:#fff;box-shadow:0 12px 35px #10254a0d}h1{margin:0 0 12px;color:#0b2a5b;font-size:23px}p{color:#66778d;line-height:1.65}a{color:#0b7f89}small{color:#8b98a8}</style></head><body><main class="card"><h1>${title}</h1><p>${message}</p><small>Assurialis · L’assurance en toute confiance</small></main></body></html>`;
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
}

export async function GET() {
  return new NextResponse('Utilisez le formulaire de confirmation de désinscription.', {
    status: 405,
    headers: { Allow: 'POST', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') || '';
  if (!token || token.length > 128) return pageResponse('Lien invalide', 'Ce lien ne peut pas être utilisé. Si vous ne souhaitez plus recevoir de communications, contactez l’organisation par un autre moyen.', 400);
  try {
    const tokenHash = sha256Hex(token);
    const delivery = await prisma.campaignDelivery.findUnique({
      where: { unsubscribeTokenHash: tokenHash },
      select: { id: true, campaignId: true, contactId: true },
    });
    if (!delivery) return pageResponse('Demande prise en compte', 'Cette adresse est déjà désinscrite ou le lien n’est plus valide.');
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      const contact = await tx.contact.findUnique({ where: { id: delivery.contactId }, select: { email: true } });
      await tx.contact.updateMany({ where: { id: delivery.contactId, status: 'ACTIVE' }, data: { status: 'UNSUBSCRIBED' } });
      if (contact) await tx.suppressionEntry.upsert({ where: { channel_value: { channel: 'EMAIL', value: contact.email } }, create: { channel: 'EMAIL', value: contact.email, contactId: delivery.contactId, reason: 'unsubscribe', source: 'email-link' }, update: { reason: 'unsubscribe', source: 'email-link' } });
      await tx.campaignDelivery.updateMany({
        where: { contactId: delivery.contactId, status: 'PENDING' },
        data: { status: 'UNSUBSCRIBED', failureMessage: 'Désinscription reçue avant l’envoi.' },
      });
      await tx.campaignEvent.createMany({
        data: [{
          campaignId: delivery.campaignId,
          deliveryId: delivery.id,
          type: 'UNSUBSCRIBED',
          source: 'unsubscribe',
          externalId: delivery.id,
          occurredAt: now,
        }],
        skipDuplicates: true,
      });
    });
    return pageResponse('Désinscription confirmée', 'Votre adresse ne recevra plus de campagnes marketing Assurialis. Les envois déjà en cours ne peuvent pas toujours être arrêtés.');
  } catch (error) {
    console.error('Unsubscribe request could not be recorded:', error instanceof Error ? error.message : 'unknown error');
    return pageResponse('Demande reçue', 'Votre demande est en cours de traitement. Si nécessaire, réessayez dans quelques instants.', 503);
  }
}
