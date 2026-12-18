import { NextRequest, NextResponse } from 'next/server';
import type { SmsDeliveryStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getSmsProvider } from '@/lib/sms';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ provider: string }> };
export async function POST(request: NextRequest, context: Context) {
  const { provider: providerName } = await context.params;
  if (!['twilio', 'vonage', 'http'].includes(providerName)) return NextResponse.json({ error: 'Unknown provider.' }, { status: 404 });
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > 32_000) return NextResponse.json({ error: 'Payload too large.' }, { status: 413 });
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = []; let byteLength = 0;
  if (reader) {
    while (true) { const { done, value } = await reader.read(); if (done) break; byteLength += value.byteLength; if (byteLength > 32_000) { await reader.cancel(); return NextResponse.json({ error: 'Payload too large.' }, { status: 413 }); } chunks.push(value); }
  }
  const raw = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    const event = await getSmsProvider(providerName).parseWebhook(request, raw);
    if (!event) return NextResponse.json({ error: 'Invalid webhook signature or payload.' }, { status: 401 });
    if (event.kind === 'stop') {
      const contact = await prisma.contact.findUnique({ where: { phoneNumber: event.phoneNumber }, select: { id: true } });
      await prisma.$transaction(async tx => {
        await tx.suppressionEntry.upsert({ where: { channel_value: { channel: 'SMS', value: event.phoneNumber } }, create: { channel: 'SMS', value: event.phoneNumber, contactId: contact?.id, reason: 'STOP', source: providerName }, update: { reason: 'STOP', source: providerName, contactId: contact?.id } });
        if (contact) await tx.smsMessage.updateMany({ where: { contactId: contact.id, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'SUPPRESSED', error: 'STOP reçu.' } });
        await tx.activityLog.create({ data: { actor: 'sms-webhook', action: 'sms.stop-received', entity: 'SuppressionEntry', metadata: { phoneNumber: event.phoneNumber, provider: providerName } } });
      });
      return NextResponse.json({ ok: true, suppressed: true });
    }
    const receipt = event.receipt;
    if (!receipt.providerMessageId || receipt.providerMessageId.length > 200) return NextResponse.json({ error: 'Provider message id missing.' }, { status: 422 });
    const message = await prisma.smsMessage.findUnique({ where: { providerMessageId: receipt.providerMessageId }, select: { id: true, campaignId: true, phoneNumber: true } });
    if (!message) return NextResponse.json({ ok: true, ignored: true });
    const mapped = receipt.status.toUpperCase() as 'SENT' | 'DELIVERED' | 'FAILED' | 'UNDELIVERED' | 'QUEUED';
    await prisma.$transaction(async tx => {
      const allowed: SmsDeliveryStatus[] = mapped === 'QUEUED' ? ['QUEUED', 'PROCESSING'] : ['QUEUED', 'PROCESSING', 'SENT'];
      const changed = await tx.smsMessage.updateMany({ where: { id: message.id, status: { in: allowed } }, data: { status: mapped, deliveredAt: mapped === 'DELIVERED' ? new Date() : undefined, error: receipt.error?.slice(0, 500) ?? null } });
      if (!changed.count) return;
      if (mapped === 'FAILED' || mapped === 'UNDELIVERED') await tx.smsCampaign.update({ where: { id: message.campaignId }, data: { failedCount: { increment: 1 } } });
      if (mapped === 'DELIVERED') await tx.smsCampaign.update({ where: { id: message.campaignId }, data: { deliveredCount: { increment: 1 } } });
      await tx.sendLog.create({ data: { actor: 'sms-webhook', channel: 'SMS', campaignId: message.campaignId, recipient: message.phoneNumber, provider: providerName, status: mapped, error: receipt.error?.slice(0, 500) } });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('SMS webhook error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Webhook could not be processed.' }, { status: 400 });
  }
}
