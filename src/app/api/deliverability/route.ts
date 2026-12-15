import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { getProviderConfiguration } from '@/lib/domain-service';
import { getWarmupLimits, validateWarmupLimits } from '@/lib/deliverability/warmup';

export const dynamic = 'force-dynamic';

const defaultLimits = [200, 500, 1000, 2000, 4000, 6000, 10000];
const schema = z.object({
  warmupEnabled: z.boolean().optional(),
  dailyLimits: z.array(z.number().int()).min(3).max(14).optional(),
  hourlyLimit: z.number().int().min(1).max(50000).optional(),
  startWarmup: z.boolean().optional(),
});

async function settings() {
  return prisma.deliverabilitySettings.upsert({
    where: { id: 'default' }, update: {}, create: { id: 'default', dailyLimits: defaultLimits },
  });
}

function responseShape(value: Awaited<ReturnType<typeof settings>>) {
  const provider = getProviderConfiguration();
  return {
    settings: {
      ...value,
      activeLimits: getWarmupLimits(value),
      provider: provider.provider,
      providerConfigured: provider.configured,
      region: provider.region,
      senderVerificationFrom: provider.senderVerificationFrom,
      smtpSpfIncludeConfigured: provider.smtpSpfIncludeConfigured,
      trackingTargetConfigured: provider.trackingTargetConfigured,
    },
  };
}

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try { return NextResponse.json(responseShape(await settings())); }
  catch (error) {
    console.error('Deliverability settings load failed:', error);
    return NextResponse.json({ error: 'Impossible de charger les réglages de délivrabilité.' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez les limites de warm-up.' }, { status: 422 });
  const current = await settings();
  const limits = parsed.data.dailyLimits ?? current.dailyLimits;
  const limitsError = validateWarmupLimits(limits);
  if (limitsError) return NextResponse.json({ error: limitsError }, { status: 422 });
  const data: {
    warmupEnabled?: boolean;
    dailyLimits?: number[];
    hourlyLimit?: number;
    warmupStartedAt?: Date;
  } = {};
  if (parsed.data.warmupEnabled !== undefined) data.warmupEnabled = parsed.data.warmupEnabled;
  if (parsed.data.dailyLimits !== undefined) data.dailyLimits = limits;
  if (parsed.data.hourlyLimit !== undefined) data.hourlyLimit = parsed.data.hourlyLimit;
  if (parsed.data.startWarmup && !current.warmupStartedAt) data.warmupStartedAt = new Date();
  try {
    const updated = await prisma.deliverabilitySettings.update({ where: { id: current.id }, data });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'deliverability.settings-updated', entity: 'DeliverabilitySettings', entityId: updated.id } });
    return NextResponse.json(responseShape(updated));
  } catch (error) {
    console.error('Deliverability settings update failed:', error);
    return NextResponse.json({ error: 'Impossible d’enregistrer les réglages.' }, { status: 500 });
  }
}
