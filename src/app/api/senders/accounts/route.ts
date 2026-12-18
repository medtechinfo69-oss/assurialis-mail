import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { encryptSecret } from '@/lib/senders/secret';
import { isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';

export const dynamic = 'force-dynamic';
const schema = z.object({ name: z.string().trim().min(2).max(120), host: z.string().trim().regex(/^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[A-Za-z]{2,}$/, 'Hôte SMTP invalide.'), port: z.number().int().min(1).max(65535), username: z.string().trim().min(1).max(320), password: z.string().min(1).max(1024), fromName: z.string().trim().min(1).max(120), fromEmail: z.string().trim().email().max(320), dailyLimit: z.number().int().min(1).max(100000), hourlyLimit: z.number().int().min(1).max(50000) }).strict();
export async function GET() {
  const user = await requireUser(); if (!user) return unauthorized();
  const accounts = await prisma.senderAccount.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true, name: true, host: true, port: true, username: true, fromName: true, fromEmail: true, domain: true, isActive: true, dailyLimit: true, hourlyLimit: true, sentCount: true, bouncedCount: true, consecutiveErrors: true, lastError: true, warmupStartedAt: true, usageHourSent: true, usageDaySent: true, createdAt: true } });
  return NextResponse.json({ accounts });
}
export async function POST(request: NextRequest) {
  const user = await requireUser(); if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez les paramètres SMTP et les limites.' }, { status: 422 });
  const data = parsed.data;
  const domain = data.fromEmail.split('@')[1]?.toLowerCase();
  const identity = domain ? await prisma.senderIdentity.findFirst({ where: { email: data.fromEmail.toLowerCase(), status: 'VERIFIED', emailVerifiedAt: { not: null }, domain: { domain, status: 'VERIFIED', verifiedForSending: true } }, include: { domain: true } }) : null;
  if (!identity || !identity.domain.lastCheckedAt || Date.now() - identity.domain.lastCheckedAt.getTime() > 7 * 86400_000 || !isDomainVerifiedForCurrentProvider(identity.domain, 'smtp')) return NextResponse.json({ error: 'L’adresse From doit être confirmée et son domaine doit avoir des DNS SPF/DKIM/DMARC vérifiés pour SMTP depuis moins de 7 jours.' }, { status: 422 });
  try {
    const secret = encryptSecret(data.password);
    const account = await prisma.senderAccount.create({ data: { name: data.name, host: data.host, port: data.port, username: data.username, passwordEncrypted: secret.encrypted, passwordIv: secret.iv, fromName: data.fromName, fromEmail: data.fromEmail.toLowerCase(), domain: identity.domain.domain, isActive: true, dailyLimit: data.dailyLimit, hourlyLimit: data.hourlyLimit, warmupStartedAt: new Date() }, select: { id: true, name: true, host: true, port: true, fromEmail: true, domain: true, isActive: true, dailyLimit: true, hourlyLimit: true } });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'sender-account.created', entity: 'SenderAccount', entityId: account.id } });
    return NextResponse.json({ account }, { status: 201 });
  } catch (error) {
    console.error('Sender account configuration failed:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Impossible de chiffrer ou enregistrer ce compte. Vérifiez la clé serveur.' }, { status: 500 });
  }
}
