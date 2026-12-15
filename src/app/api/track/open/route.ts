import { prisma } from '@/lib/prisma';
import { sha256Hex } from '@/lib/campaign-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PIXEL = Uint8Array.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 255, 255, 255, 0, 0, 0, 33, 249, 4, 1, 0, 0, 0, 0,
  44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
]);

function pixelResponse() {
  return new Response(PIXEL, {
    status: 200,
    headers: {
      'Content-Type': 'image/gif',
      'Content-Length': String(PIXEL.byteLength),
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      Pragma: 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  });
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get('token');
  if (!token || token.length > 128) return pixelResponse();
  try {
    const tokenHash = sha256Hex(token);
    const delivery = await prisma.campaignDelivery.findUnique({
      where: { trackingTokenHash: tokenHash },
      select: { id: true, campaignId: true, status: true, firstOpenedAt: true },
    });
    if (!delivery || !['SENT', 'BOUNCED', 'COMPLAINED'].includes(delivery.status)) return pixelResponse();
    const now = new Date();
    const first = await prisma.campaignDelivery.updateMany({
      where: { id: delivery.id, firstOpenedAt: null },
      data: { firstOpenedAt: now, lastOpenedAt: now, openCount: { increment: 1 } },
    });
    if (first.count) {
      await prisma.campaignEvent.createMany({
        data: [{ campaignId: delivery.campaignId, deliveryId: delivery.id, type: 'OPEN', source: 'internal', occurredAt: now }],
        skipDuplicates: true,
      });
    } else {
      await prisma.campaignDelivery.update({
        where: { id: delivery.id },
        data: { lastOpenedAt: now, openCount: { increment: 1 } },
      });
    }
  } catch {
    // Tracking is best-effort; a reporting issue must never break the recipient's email client.
  }
  return pixelResponse();
}
