import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';
const CATALOG = [
  { channel: 'EMAIL', provider: 'smtp', label: 'Generic SMTP', adapter: true }, { channel: 'EMAIL', provider: 'ses', label: 'Amazon SES API', adapter: false }, { channel: 'EMAIL', provider: 'brevo', label: 'Brevo API', adapter: false }, { channel: 'EMAIL', provider: 'mailjet', label: 'Mailjet API', adapter: false },
  { channel: 'SMS', provider: 'twilio', label: 'Twilio', adapter: true }, { channel: 'SMS', provider: 'vonage', label: 'Vonage', adapter: true }, { channel: 'SMS', provider: 'http', label: 'Generic HTTP', adapter: true },
] as const;
function configured(channel: string, provider: string) {
  if (channel === 'EMAIL') {
    if (provider === 'smtp') return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
    if (provider === 'ses') return Boolean(process.env.SES_ACCESS_KEY && process.env.SES_SECRET_KEY);
    if (provider === 'brevo') return Boolean(process.env.BREVO_SMTP_LOGIN && process.env.BREVO_SMTP_KEY);
    if (provider === 'mailjet') return Boolean(process.env.MAILJET_API_KEY && process.env.MAILJET_API_SECRET);
  }
  if (provider === 'twilio') return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  if (provider === 'vonage') return Boolean(process.env.VONAGE_API_KEY && process.env.VONAGE_API_SECRET && process.env.VONAGE_STATUS_URL && process.env.VONAGE_WEBHOOK_SECRET);
  return Boolean(process.env.SMS_HTTP_URL && process.env.SMS_HTTP_API_KEY && process.env.SMS_HTTP_STATUS_URL && process.env.SMS_WEBHOOK_SECRET);
}
export async function GET() {
  const user = await requireUser(); if (!user) return unauthorized();
  const [records, smtpAccountCount] = await Promise.all([prisma.messagingProvider.findMany(), prisma.senderAccount.count({ where: { isActive: true } })]);
  const providers = CATALOG.map(item => {
    const saved = records.find(r => r.channel === item.channel && r.provider === item.provider);
    const ready = configured(item.channel, item.provider) || (item.channel === 'EMAIL' && item.provider === 'smtp' && smtpAccountCount > 0);
    return { ...item, configured: ready, status: !item.adapter ? 'NOT_IMPLEMENTED' : ready ? (saved?.status === 'ERROR' ? 'ERROR' : 'CONFIGURED') : 'NOT_CONFIGURED', dailyLimit: saved?.dailyLimit ?? null, monthlyLimit: saved?.monthlyLimit ?? null, costPerMessage: saved?.costPerMessage?.toString() ?? '', isDefault: saved?.isDefault ?? (ready && (item.channel === 'EMAIL' ? item.adapter && process.env.MAIL_PROVIDER?.trim().toLowerCase() === item.provider : (process.env.SMS_PROVIDER || 'twilio').trim().toLowerCase() === item.provider)), isFallback: saved?.isFallback ?? false, commercialModel: saved?.commercialModel ?? 'VARIABLE' };
  });
  return NextResponse.json({ providers });
}
const schema = z.object({ channel: z.enum(['EMAIL', 'SMS']), provider: z.string().min(2).max(40), dailyLimit: z.number().int().min(0).max(10_000_000).nullable(), monthlyLimit: z.number().int().min(0).max(100_000_000).nullable(), costPerMessage: z.string().regex(/^\d{1,6}(\.\d{1,6})?$/).nullable(), commercialModel: z.enum(['FREE_TIER', 'PAID', 'VARIABLE']), isDefault: z.boolean(), isFallback: z.boolean() }).strict();
export async function PUT(request: NextRequest) {
  const user = await requireUser(); if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Paramètres fournisseur invalides.' }, { status: 422 });
  const item = CATALOG.find(x => x.channel === parsed.data.channel && x.provider === parsed.data.provider);
  if (!item) return NextResponse.json({ error: 'Fournisseur inconnu.' }, { status: 404 });
  if ((parsed.data.isDefault || parsed.data.isFallback) && !item.adapter) return NextResponse.json({ error: 'Ce connecteur API n’est pas implémenté. Utilisez un relais SMTP compatible.' }, { status: 409 });
  if (item.channel === 'EMAIL' && parsed.data.isFallback) return NextResponse.json({ error: 'Le fallback automatique e-mail entre fournisseurs n’est pas encore pris en charge.' }, { status: 409 });
  const isReady = configured(item.channel, item.provider) || (item.channel === 'EMAIL' && item.provider === 'smtp' && await prisma.senderAccount.count({ where: { isActive: true } }) > 0);
  if ((parsed.data.isDefault || parsed.data.isFallback) && !isReady) return NextResponse.json({ error: 'Configurez les identifiants côté serveur avant de sélectionner ce fournisseur.' }, { status: 409 });
  try {
    await prisma.$transaction(async tx => {
      if (parsed.data.isDefault) await tx.messagingProvider.updateMany({ where: { channel: item.channel }, data: { isDefault: false } });
      if (parsed.data.isFallback) await tx.messagingProvider.updateMany({ where: { channel: item.channel }, data: { isFallback: false } });
      await tx.messagingProvider.upsert({ where: { channel_provider: { channel: item.channel, provider: item.provider } }, create: { channel: item.channel, provider: item.provider, dailyLimit: parsed.data.dailyLimit, monthlyLimit: parsed.data.monthlyLimit, costPerMessage: parsed.data.costPerMessage, commercialModel: parsed.data.commercialModel, configured: isReady, status: isReady ? 'CONFIGURED' : 'NOT_CONFIGURED', isDefault: parsed.data.isDefault, isFallback: parsed.data.isFallback }, update: { dailyLimit: parsed.data.dailyLimit, monthlyLimit: parsed.data.monthlyLimit, costPerMessage: parsed.data.costPerMessage, commercialModel: parsed.data.commercialModel, configured: isReady, status: isReady ? 'CONFIGURED' : 'NOT_CONFIGURED', isDefault: parsed.data.isDefault, isFallback: parsed.data.isFallback } });
    });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'provider.settings-updated', entity: item.channel, metadata: { provider: item.provider, isDefault: parsed.data.isDefault, isFallback: parsed.data.isFallback } } });
    return NextResponse.json({ ok: true });
  } catch (error) { console.error('Provider settings save failed:', error); return NextResponse.json({ error: 'Impossible d’enregistrer les paramètres.' }, { status: 500 }); }
}
