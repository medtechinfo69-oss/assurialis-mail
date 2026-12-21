import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { createSmsProvider, getConfiguredSmsProvider, isStop, verifySmsWebhook, verifyVonageWebhookToken } from '@/lib/sms';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function constantTimeMatch(expected: string, actual: string | null) {
  if (!actual) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function processWebhook(req: NextRequest, method: 'GET' | 'POST') {
  const configured = await getConfiguredSmsProvider();
  let body: Record<string, unknown>;
  let raw = '';
  const requestUrl = new URL(req.url);
  const token = requestUrl.searchParams.get('token');

  if (method === 'GET') {
    body = Object.fromEntries(requestUrl.searchParams.entries());
    delete body.token;
  } else {
    raw = await req.text();
    const contentType = req.headers.get('content-type') ?? '';
    if (contentType.includes('application/x-www-form-urlencoded')) {
      body = Object.fromEntries(new URLSearchParams(raw).entries());
    } else {
      try { body = JSON.parse(raw) as Record<string, unknown>; }
      catch { return NextResponse.json({ error: 'Invalid webhook payload.' }, { status: 400 }); }
    }
  }

  const vonageAuthenticated = configured.kind === 'vonage'
    && verifyVonageWebhookToken(token, configured.credentials.apiSecret ?? '');
  const genericAuthenticated = method === 'POST'
    && verifySmsWebhook(raw, req.headers.get('x-sms-signature'));
  if (!vonageAuthenticated && !genericAuthenticated) {
    return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  const provider = createSmsProvider(configured.kind, configured.credentials);
  const parsed = provider.parseWebhook(body);
  const messageText = String(body.text ?? body.message ?? body.Body ?? '');
  if (isStop(messageText)) {
    const phone = String(body.msisdn ?? body.from ?? body.From ?? body.phone ?? '');
    const normalizedPhone = phone.startsWith('+') ? phone : `+${phone}`;
    if (/^\+[1-9]\d{7,14}$/.test(normalizedPhone)) {
      await prisma.suppressionEntry.upsert({
        where: { channel_address: { channel: 'SMS', address: normalizedPhone } },
        create: { channel: 'SMS', address: normalizedPhone, reason: 'STOP', source: 'sms-webhook' },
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
  if (['DELIVERED', 'FAILED', 'UNDELIVERED'].includes(message.status) || message.status === status) {
    return NextResponse.json({ ok: true, duplicate: true });
  }
  await prisma.$transaction(async (tx) => {
    const changed = await tx.smsMessage.updateMany({
      where: { id: message.id, status: { in: ['SENT', 'QUEUED', 'PROCESSING'] } },
      data: { status, ...(status === 'DELIVERED' ? { deliveredAt: new Date() } : {}) },
    });
    if (!changed.count) return;
    if (status === 'DELIVERED') {
      await tx.smsCampaign.update({ where: { id: message.campaignId }, data: { deliveredCount: { increment: 1 } } });
    } else if (status === 'FAILED' || status === 'UNDELIVERED') {
      await tx.smsCampaign.update({ where: { id: message.campaignId }, data: { failedCount: { increment: 1 } } });
    }
    await tx.activityLog.create({
      data: { actor: 'sms-webhook', action: 'sms.status.updated', entity: 'SmsMessage', entityId: message.id, metadata: { status, provider: configured.kind } },
    });
  });
  return NextResponse.json({ ok: true });
}

export async function GET(req: NextRequest) { return processWebhook(req, 'GET'); }
export async function POST(req: NextRequest) { return processWebhook(req, 'POST'); }
