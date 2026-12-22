import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { encryptSecret } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const rows = await prisma.providerConfig.findMany({ where: { channel: 'email' }, orderBy: { provider: 'asc' } });
  return NextResponse.json({ providers: rows.map(({ encryptedCredentials, ...row }) => ({ ...row, configured: Boolean(encryptedCredentials) })) });
}

export async function PUT(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = z.object({
    channel: z.literal('email'), provider: z.enum(['smtp', 'brevo', 'ses', 'mailjet', 'generic']),
    tier: z.enum(['free', 'paid']).optional(), dailyLimit: z.number().int().nonnegative().nullable().optional(),
    monthlyLimit: z.number().int().nonnegative().nullable().optional(), costPerMessage: z.number().nonnegative().nullable().optional(),
    credentials: z.string().max(5000).optional(), isDefault: z.boolean().optional(), isFallback: z.boolean().optional(),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid provider configuration.' }, { status: 422 });
  const { credentials, ...data } = parsed.data;
  try {
    if (data.isDefault) await prisma.providerConfig.updateMany({ where: { channel: 'email' }, data: { isDefault: false } });
    const record = await prisma.providerConfig.upsert({
      where: { channel_provider: { channel: 'email', provider: data.provider } },
      create: { ...data, status: credentials ? 'configured' : 'not_configured', encryptedCredentials: credentials ? encryptSecret(credentials) : null },
      update: { ...data, ...(credentials ? { encryptedCredentials: encryptSecret(credentials), status: 'configured' } : {}) },
    });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'provider.configured', entity: 'ProviderConfig', entityId: record.id, metadata: { channel: 'email', provider: record.provider } } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Could not save provider settings.' }, { status: 500 });
  }
}
