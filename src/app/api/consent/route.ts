import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { sha256Hex } from '@/lib/campaign-security';

const schema = z.object({
  token: z.string().min(20).max(128),
  noticeAcknowledged: z.literal(true),
  partnerOptIn: z.literal(true),
  smsOptIn: z.boolean().optional().default(false),
  termsVersion: z.string().min(1).max(80),
});

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token') ?? '';
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(token)) return NextResponse.json({ valid: false }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  const delivery = await prisma.campaignDelivery.findUnique({ where: { consentTokenHash: sha256Hex(token) }, select: { status: true, contact: { select: { status: true } } } }).catch(() => null);
  const valid = Boolean(delivery && delivery.contact.status === 'ACTIVE' && ['SENT', 'BOUNCED', 'COMPLAINED'].includes(delivery.status));
  return NextResponse.json({ valid }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Lien ou choix de consentement invalide.' }, { status: 422 });
  try {
    const tokenHash = sha256Hex(parsed.data.token);
    const delivery = await prisma.campaignDelivery.findUnique({
      where: { consentTokenHash: tokenHash },
      select: { id: true, contactId: true, status: true, contact: { select: { status: true } } },
    });
    if (!delivery || delivery.contact.status !== 'ACTIVE' || !['SENT', 'BOUNCED', 'COMPLAINED'].includes(delivery.status)) {
      return NextResponse.json({ error: 'Lien expiré ou invalide. Vous pouvez contacter Assurialis pour obtenir de l’aide.' }, { status: 404 });
    }
    const now = new Date();
    await prisma.$transaction(async tx => {
      const claimed = await tx.campaignDelivery.updateMany({ where: { id: delivery.id, consentTokenHash: tokenHash }, data: { consentTokenHash: null } });
      if (!claimed.count) throw new Error('CONSENT_LINK_ALREADY_USED');
      await tx.contact.update({ where: { id: delivery.contactId }, data: { consentSource: 'campaign-consent-link', consentAt: now } });
      await tx.consentRecord.create({ data: {
        contactId: delivery.contactId,
        noticeAcknowledged: true,
        partnerOptIn: true,
        smsOptIn: parsed.data.smsOptIn,
        termsVersion: parsed.data.termsVersion,
        ipAddress: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim().slice(0, 64) ?? null,
        userAgent: request.headers.get('user-agent')?.slice(0, 512) ?? null,
      } });
    });
    return NextResponse.json({ ok: true, recordedAt: now.toISOString() }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof Error && error.message === 'CONSENT_LINK_ALREADY_USED') return NextResponse.json({ error: 'Ce lien a déjà été utilisé.' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    console.error('Consent recording failed:', error);
    return NextResponse.json({ error: 'Impossible d’enregistrer votre choix pour le moment.' }, { status: 500 });
  }
}
