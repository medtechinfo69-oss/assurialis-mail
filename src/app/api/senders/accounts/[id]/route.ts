import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
const schema = z.object({ isActive: z.boolean().optional(), dailyLimit: z.number().int().min(1).max(100000).optional(), hourlyLimit: z.number().int().min(1).max(50000).optional(), restartWarmup: z.boolean().optional() }).strict();
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(); if (!user) return unauthorized();
  const { id } = await params; const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Réglages invalides.' }, { status: 422 });
  const { restartWarmup, ...data } = parsed.data;
  try {
    const account = await prisma.senderAccount.update({ where: { id }, data: { ...data, ...(restartWarmup ? { warmupStartedAt: new Date(), usageDaySent: 0, usageHourSent: 0 } : {}) }, select: { id: true, name: true, isActive: true, dailyLimit: true, hourlyLimit: true, warmupStartedAt: true } });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'sender-account.updated', entity: 'SenderAccount', entityId: id } });
    return NextResponse.json({ account });
  } catch { return NextResponse.json({ error: 'Compte expéditeur introuvable.' }, { status: 404 }); }
}
