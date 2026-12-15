import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sha256Hex, verifyTrackedLinkSignature } from '@/lib/campaign-security';
import { isSafeHttpsUrl } from '@/lib/email/templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function invalidRedirect() {
  return new NextResponse('Lien de suivi invalide.', {
    status: 400,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const token = params.get('token') ?? '';
  const blockId = params.get('block') ?? '';
  const targetUrl = params.get('url') ?? '';
  const signature = params.get('signature') ?? '';
  if (!token || token.length > 128 || !/^[A-Za-z0-9_-]{1,64}$/.test(blockId) || targetUrl.length > 2048 ||
      !isSafeHttpsUrl(targetUrl) || !targetUrl || !verifyTrackedLinkSignature(token, blockId, targetUrl, signature)) {
    return invalidRedirect();
  }
  try {
    const delivery = await prisma.campaignDelivery.findUnique({
      where: { trackingTokenHash: sha256Hex(token) },
      select: { id: true, campaignId: true, status: true, firstClickedAt: true },
    });
    if (!delivery || !['SENT', 'BOUNCED', 'COMPLAINED'].includes(delivery.status)) return invalidRedirect();
    const now = new Date();
    const first = await prisma.campaignDelivery.updateMany({
      where: { id: delivery.id, firstClickedAt: null },
      data: { firstClickedAt: now, lastClickedAt: now, clickCount: { increment: 1 } },
    });
    if (first.count) {
      await prisma.campaignEvent.createMany({
        data: [{ campaignId: delivery.campaignId, deliveryId: delivery.id, type: 'CLICK', source: 'internal', url: targetUrl, occurredAt: now }],
        skipDuplicates: true,
      });
    } else {
      await prisma.campaignDelivery.update({
        where: { id: delivery.id },
        data: { lastClickedAt: now, clickCount: { increment: 1 } },
      });
    }
  } catch {
    // The validated destination is still safe to open if tracking storage is temporarily unavailable.
  }
  return NextResponse.redirect(new URL(targetUrl), {
    status: 302,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}
