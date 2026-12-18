import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSmsProvider, getConfiguredSmsProvider, isStop, verifySmsWebhook, verifyTwilioWebhook } from '@/lib/sms';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const raw = await req.text();
  const configured = await getConfiguredSmsProvider();
  const signature = req.headers.get('x-twilio-signature') ?? req.headers.get('x-sms-signature');
  let body: Record<string, string>;
  const contentType = req.headers.get('content-type') ?? '';
  if (contentType.includes('application/x-www-form-urlencoded')) {
    body = Object.fromEntries(new URLSearchParams(raw).entries());
  } else {
    try { body = JSON.parse(raw) as Record<string, string>; }
    catch { return NextResponse.json({ error: 'Invalid webhook payload.' }, { status: 400 }); }
  }

  const valid = configured.kind === 'twilio'
    ? verifyTwilioWebhook(req.url, body, signature, configured.credentials.authToken ?? process.env.TWILIO_AUTH_TOKEN ?? '')
    : verifySmsWebhook(raw, signature);
  if (!valid) return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });

  const provider = createSmsProvider(configured.kind, configured.credentials);
  const parsed = provider.parseWebhook(body);
  const messageText = String(body.Body ?? body.text ?? '');
  if (isStop(messageText)) {
    const phone = String(body.From ?? body.msisdn ?? body.phone ?? '');
    if (/^\+[1-9]\d{7,14}$/.test(phone)) {
      await prisma.suppressionEntry.upsert({
        where: { channel_address: { channel: 'SMS', address: phone } },
        create: { channel: 'SMS', address: phone, reason: 'STOP', source: 'sms-webhook' },
        update: { reason: 'STOP', source: 'sms-webhook' },
      });
    }
    await prisma.activityLog.create({ data: { actor: 'sms-webhook', action: 'sms.opt_out', entity: 'SuppressionEntry', metadata: { channel: 'SMS', reason: 'STOP' } } });
    return NextResponse.json({ ok: true, action: 'suppressed' });
  }

  if (!parsed.id) return NextResponse.json({ ok: true, ignored: true });
  const status = parsed.status.toUpperCase() as 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'UNDELIVERED';
  const message = await prisma.smsMessage.findFirst({ where: { providerId: parsed.id } });
  if (!message) return NextResponse.json({ ok: true, ignored: true });
  if (['DELIVERED', 'FAILED', 'UNDELIVERED'].includes(message.status) || message.status === status) return NextResponse.json({ ok: true, duplicate: true });
  await prisma.$transaction(async (tx) => {
    const changed = await tx.smsMessage.updateMany({
      where: { id: message.id, status: { not: 'DELIVERED' } },
      data: { status, ...(status === 'DELIVERED' ? { deliveredAt: new Date() } : {}) },
    });
    if (!changed.count) return;
    if (status === 'DELIVERED') await tx.smsCampaign.update({ where: { id: message.campaignId }, data: { deliveredCount: { increment: 1 } } });
    await tx.activityLog.create({
      data: { actor: 'sms-webhook', action: 'sms.status.updated', entity: 'SmsMessage', entityId: message.id, metadata: { status, provider: configured.kind } },
    });
  });
  return NextResponse.json({ ok: true });
}
