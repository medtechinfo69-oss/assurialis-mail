import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { smsSegments } from '@/lib/sms/provider';
import { getSmsProvider, smsProviderConfigured } from '@/lib/sms';
import { getPublicAppOrigin } from '@/lib/campaign-security';

export const dynamic = 'force-dynamic';
const schema = z.object({ name: z.string().trim().min(2).max(160), message: z.string().trim().min(1).max(1400), senderId: z.string().trim().refine(v => /^[A-Za-z0-9 ]{1,11}$/.test(v) || /^\+[1-9]\d{7,14}$/.test(v), 'Sender ID invalide.'), listId: z.string().min(1), scheduledAt: z.string().datetime().optional() }).strict();

export async function GET() {
  const user = await requireUser(); if (!user) return unauthorized();
  const campaigns = await prisma.smsCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { _count: { select: { messages: true } } } });
  const lists = await prisma.contactList.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } });
  return NextResponse.json({ campaigns, lists });
}

export async function POST(request: NextRequest) {
  const user = await requireUser(); if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez le nom, le message, l’expéditeur et la liste.' }, { status: 422 });
  const selectedProvider = await prisma.messagingProvider.findFirst({ where: { channel: 'SMS', isDefault: true }, select: { provider: true, configured: true } });
  const providerName = selectedProvider?.provider ?? process.env.SMS_PROVIDER?.trim().toLowerCase() ?? 'twilio';
  if (selectedProvider && !selectedProvider.configured) return NextResponse.json({ error: 'Le fournisseur SMS par défaut n’est pas configuré côté serveur.' }, { status: 409 });
  let provider;
  try {
    if (!smsProviderConfigured(providerName)) return NextResponse.json({ error: `Identifiants, webhook ou URLs de ${providerName} incomplets. Vérifiez Paramètres et les variables serveur.` }, { status: 409 });
    getPublicAppOrigin();
    provider = getSmsProvider(providerName);
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Fournisseur SMS invalide.' }, { status: 422 }); }
  const list = await prisma.contactList.findUnique({ where: { id: parsed.data.listId }, select: { id: true } });
  if (!list) return NextResponse.json({ error: 'Liste introuvable.' }, { status: 404 });
  const base = { lists: { some: { listId: list.id } }, status: 'ACTIVE' as const };
  const smsConsent = { phoneNumber: { not: null }, consentAt: { not: null }, consentSource: { not: '' }, consentRecords: { some: { noticeAcknowledged: true, partnerOptIn: true, smsOptIn: true } }, suppressionEntries: { none: { channel: 'SMS' as const } } };
  const [recipientCount, missingConsent] = await Promise.all([
    prisma.contact.count({ where: { AND: [base, smsConsent] } }),
    prisma.contact.findMany({ where: { AND: [base, { OR: [{ phoneNumber: null }, { consentAt: null }, { consentSource: null }, { consentSource: '' }, { consentRecords: { none: { noticeAcknowledged: true, partnerOptIn: true, smsOptIn: true } } }, { suppressionEntries: { some: { channel: 'SMS' } } }] }] }, select: { email: true, phoneNumber: true }, take: 101 }),
  ]);
  if (missingConsent.length) return NextResponse.json({ error: `${missingConsent.length > 100 ? 'Plus de 100' : missingConsent.length} contact(s) actif(s) ne sont pas éligibles : numéro E.164, preuve d’opt-in SMS, source/date de consentement ou statut de suppression. Campagne bloquée.`, missingConsent: missingConsent.slice(0, 100) }, { status: 422 });
  if (!recipientCount) return NextResponse.json({ error: 'La liste ne contient aucun contact SMS éligible.' }, { status: 422 });
  const scheduledAt = parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : new Date();
  if (scheduledAt.getTime() < Date.now() - 60_000 || scheduledAt.getTime() > Date.now() + 30 * 86400_000) return NextResponse.json({ error: 'Programmez entre maintenant et les 30 prochains jours.' }, { status: 422 });
  const text = `${parsed.data.message}\nSTOP SMS pour vous désinscrire.`;
  const metrics = smsSegments(text);
  const providerConfig = await prisma.messagingProvider.findUnique({ where: { channel_provider: { channel: 'SMS', provider: provider.name } }, select: { costPerMessage: true } });
  const costPerSegment = providerConfig?.costPerMessage?.toNumber() ?? null;
  const campaign = await prisma.$transaction(async tx => {
    const created = await tx.smsCampaign.create({ data: { name: parsed.data.name, message: parsed.data.message, senderId: parsed.data.senderId, provider: provider.name, listId: list.id, status: scheduledAt.getTime() > Date.now() + 60_000 ? 'SCHEDULED' : 'SENDING', scheduledAt, totalCount: recipientCount } });
    await tx.activityLog.create({ data: { actor: user.email, action: 'sms.campaign-created', entity: 'SmsCampaign', entityId: created.id, metadata: { recipients: recipientCount, provider: provider.name, segments: metrics.segments, encoding: metrics.encoding } } });
    return created;
  });
  return NextResponse.json({ campaign, estimate: { encoding: metrics.encoding, units: metrics.units, segments: metrics.segments, capacity: metrics.capacity, recipients: recipientCount, totalSegments: metrics.segments * recipientCount, costPerMessage: costPerSegment, totalCost: costPerSegment === null ? null : costPerSegment * metrics.segments * recipientCount } }, { status: 201 });
}
