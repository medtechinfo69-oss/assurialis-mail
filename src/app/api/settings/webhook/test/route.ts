import { createHmac, randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireUser, unauthorized } from '@/lib/api';
import { verifyMailWebhookSignature } from '@/lib/campaign-security';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const secret = process.env.MAIL_WEBHOOK_SECRET;
  if (!secret || secret.length < 32) {
    return NextResponse.json(
      { ok: false, error: 'MAIL_WEBHOOK_SECRET est absent ou contient moins de 32 caractères.' },
      { status: 503 },
    );
  }

  const startedAt = Date.now();
  const timestamp = String(Math.floor(startedAt / 1000));
  const rawBody = JSON.stringify({
    id: `selftest-${randomUUID()}`,
    type: 'delivered',
    dryRun: true,
    checkedAt: new Date(startedAt).toISOString(),
  });
  const signature = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
  const valid = verifyMailWebhookSignature({ rawBody, timestamp, signature, now: startedAt });
  const badValid = verifyMailWebhookSignature({
    rawBody,
    timestamp,
    signature: `sha256=${'0'.repeat(64)}`,
    now: startedAt,
  });

  if (!valid || badValid) {
    return NextResponse.json(
      { ok: false, error: 'La vérification HMAC-SHA256 du webhook a échoué.' },
      { status: 500 },
    );
  }

  const appOrigin = (process.env.APP_URL?.trim() || 'https://assurialis-mail.vercel.app').replace(/\/$/, '');
  const verifiedAt = new Date().toISOString();
  await prisma.activityLog
    .create({
      data: {
        actor: user.email,
        action: 'settings.webhook_verified',
        entity: 'MailWebhook',
        entityId: 'smtp-webhook',
        metadata: { algorithm: 'HMAC-SHA256', rejectsBadSignature: true, dryRun: true },
      },
    })
    .catch(() => {});

  return NextResponse.json(
    {
      ok: true,
      endpointUrl: `${appOrigin}/api/webhooks/mail`,
      algorithm: 'HMAC-SHA256',
      signatureValid: true,
      rejectsInvalidSignature: true,
      latencyMs: Date.now() - startedAt,
      verifiedAt,
      dryRun: true,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
