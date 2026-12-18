import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { normalizeEmail } from '@/lib/contacts';
import { verifyMailWebhookSignature } from '@/lib/campaign-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const webhookSchema = z.object({
  id: z.string().trim().min(1).max(255),
  type: z.enum(['delivered', 'bounce', 'complaint']),
  messageId: z.string().trim().max(512).optional(),
  email: z.string().trim().email().max(320).optional(),
  campaignId: z.string().trim().min(1).max(128).optional(),
  reason: z.string().trim().max(500).optional(),
  occurredAt: z.string().datetime().optional(),
}).strict();

function normalizedMessageId(value: string) {
  return value.trim().replace(/^<|>$/g, '').toLowerCase();
}

export async function POST(request: Request) {
  const length = Number(request.headers.get('content-length') || '0');
  if (length > 64_000) return NextResponse.json({ error: 'Corps trop volumineux.' }, { status: 413 });
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return NextResponse.json({ error: 'Corps trop volumineux.' }, { status: 413 });
  if (!verifyMailWebhookSignature({
    rawBody,
    timestamp: request.headers.get('x-assurialis-timestamp'),
    signature: request.headers.get('x-assurialis-signature'),
  })) return NextResponse.json({ error: 'Signature de webhook invalide.' }, { status: 401 });
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: 'JSON invalide.' }, { status: 400 }); }
  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Événement de délivrabilité invalide.' }, { status: 422 });

  const input = parsed.data;
  const externalId = input.id;
  const existingEvent = await prisma.campaignEvent.findUnique({ where: { source_externalId: { source: 'smtp-webhook', externalId } }, select: { id: true } });
  if (existingEvent) return NextResponse.json({ ok: true, duplicate: true });

  let delivery = input.messageId
    ? await prisma.campaignDelivery.findUnique({ where: { messageId: normalizedMessageId(input.messageId) }, include: { contact: { select: { id: true, email: true } } } })
    : null;
  if (!delivery && input.email) {
    const matches = await prisma.campaignDelivery.findMany({
      where: {
        status: { in: ['SENT', 'BOUNCED', 'COMPLAINED'] },
        contact: { email: normalizeEmail(input.email) },
        ...(input.campaignId ? { campaignId: input.campaignId } : {}),
      },
      include: { contact: { select: { id: true, email: true } } },
      orderBy: { sentAt: 'desc' },
      take: 2,
    });
    if (matches.length === 1) delivery = matches[0]!;
    else if (matches.length > 1) return NextResponse.json({ error: 'messageId ou campaignId requis pour identifier cet événement sans ambiguïté.' }, { status: 422 });
  }
  if (!delivery || (input.campaignId && delivery.campaignId !== input.campaignId)) {
    return NextResponse.json({ error: 'Aucun envoi correspondant.' }, { status: 404 });
  }
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  const eventType = input.type === 'bounce' ? 'BOUNCED' : input.type === 'complaint' ? 'COMPLAINED' : 'DELIVERED';
  try {
    await prisma.$transaction(async (tx) => {
      await tx.campaignEvent.create({
        data: {
          campaignId: delivery!.campaignId,
          deliveryId: delivery!.id,
          type: eventType,
          source: 'smtp-webhook',
          externalId,
          occurredAt,
          metadata: input.reason ? { reason: input.reason } as Prisma.InputJsonValue : undefined,
        },
      });
      if (input.type === 'delivered') {
        await tx.campaignDelivery.updateMany({ where: { id: delivery!.id, deliveredAt: null }, data: { deliveredAt: occurredAt } });
        return;
      }
      if (input.type === 'bounce') {
        await tx.campaignDelivery.updateMany({
          where: { id: delivery!.id, status: { in: ['SENT', 'BOUNCED'] } },
          data: { status: 'BOUNCED', failureMessage: input.reason?.slice(0, 500) || 'Rebond signalé par le fournisseur SMTP.' },
        });
        await tx.contact.updateMany({ where: { id: delivery!.contactId, status: 'ACTIVE' }, data: { status: 'BOUNCED' } });
        await tx.suppressionEntry.upsert({ where: { channel_value: { channel: 'EMAIL', value: delivery!.contact.email } }, create: { channel: 'EMAIL', value: delivery!.contact.email, contactId: delivery!.contactId, reason: 'bounce', source: 'mail-webhook' }, update: { reason: 'bounce', source: 'mail-webhook' } });
        const sendLog = await tx.sendLog.findFirst({ where: { channel: 'EMAIL', campaignId: delivery!.campaignId, recipient: delivery!.contact.email, senderAccountId: { not: null }, status: 'SENT' }, orderBy: { sentAt: 'desc' } });
        if (sendLog?.senderAccountId) {
          await tx.sendLog.update({ where: { id: sendLog.id }, data: { status: 'BOUNCED' } });
          const account = await tx.senderAccount.findUnique({ where: { id: sendLog.senderAccountId }, select: { sentCount: true, bouncedCount: true } });
          if (account) await tx.senderAccount.update({ where: { id: sendLog.senderAccountId }, data: { bouncedCount: { increment: 1 }, ...(account.sentCount >= 20 && (account.bouncedCount + 1) / account.sentCount > 0.05 ? { isActive: false, lastError: 'En pause automatique : taux de rebond supérieur à 5 %.' } : {}) } });
        }
      } else {
        await tx.campaignDelivery.updateMany({
          where: { id: delivery!.id, status: { in: ['SENT', 'BOUNCED', 'COMPLAINED'] } },
          data: { status: 'COMPLAINED', failureMessage: input.reason?.slice(0, 500) || 'Plainte signalée par le fournisseur SMTP.' },
        });
        await tx.contact.updateMany({ where: { id: delivery!.contactId, status: { in: ['ACTIVE', 'BOUNCED'] } }, data: { status: 'COMPLAINED' } });
        await tx.suppressionEntry.upsert({ where: { channel_value: { channel: 'EMAIL', value: delivery!.contact.email } }, create: { channel: 'EMAIL', value: delivery!.contact.email, contactId: delivery!.contactId, reason: 'complaint', source: 'mail-webhook' }, update: { reason: 'complaint', source: 'mail-webhook' } });
      }
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    console.error('Signed mail webhook could not be recorded:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Impossible d’enregistrer cet événement.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
