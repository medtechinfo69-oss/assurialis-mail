import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { buildDomainView, getMailProvider } from '@/lib/domain-service';
import { getTrackingDomain, normalizeDomainName, normalizeDkimRecords } from '@/lib/domains';
import { ensureSesIdentity } from '@/lib/ses';

export const dynamic = 'force-dynamic';

const inputSchema = z.object({
  domain: z.string().trim().min(3).max(253),
  ownedConfirmed: z.literal(true),
  manualDkimRecords: z.array(z.object({ host: z.string(), type: z.enum(['TXT', 'CNAME']), value: z.string() })).max(10).optional(),
  trackingDomain: z.string().trim().max(253).optional(),
  bimiLogoUrl: z.string().trim().url().max(1024).optional().or(z.literal('')),
  bimiVmcUrl: z.string().trim().url().max(1024).optional().or(z.literal('')),
});

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const [domains, senders] = await Promise.all([
      prisma.sendingDomain.findMany({ orderBy: [{ status: 'asc' }, { domain: 'asc' }] }),
      prisma.senderIdentity.findMany({ orderBy: [{ status: 'asc' }, { email: 'asc' }] }),
    ]);
    const safeSenders = senders.map(({ id, domainId, displayName, email, replyTo, status, emailVerifiedAt, verificationExpiresAt, lastVerificationSentAt, createdAt, updatedAt }) => ({ id, domainId, displayName, email, replyTo, status, emailVerifiedAt, verificationExpiresAt, lastVerificationSentAt, createdAt, updatedAt }));
    const sendersByDomain = new Map<string, typeof safeSenders>();
    for (const sender of safeSenders) {
      const items = sendersByDomain.get(sender.domainId) ?? [];
      items.push(sender);
      sendersByDomain.set(sender.domainId, items);
    }
    return NextResponse.json({ domains: domains.map((domain) => ({ ...buildDomainView(domain), senders: sendersByDomain.get(domain.id) ?? [] })) });
  } catch (error) {
    console.error('Failed to read sending domains:', error);
    return NextResponse.json({ error: 'Impossible de charger les domaines.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez le nom de domaine et confirmez que vous en avez le contrôle.' }, { status: 422 });
  try {
    const provider = getMailProvider();
    const domainName = normalizeDomainName(parsed.data.domain);
    const manualDkim = provider === 'smtp'
      ? normalizeDkimRecords(parsed.data.manualDkimRecords, domainName)
      : [];
    const trackingDomain = parsed.data.trackingDomain
      ? normalizeDomainName(parsed.data.trackingDomain)
      : getTrackingDomain(domainName);
    if (trackingDomain === domainName || !trackingDomain.endsWith(`.${domainName}`)) {
      return NextResponse.json({ error: 'Le sous-domaine de suivi doit appartenir au domaine expéditeur.' }, { status: 422 });
    }
    const bimiLogoUrl = parsed.data.bimiLogoUrl || null;
    const bimiVmcUrl = parsed.data.bimiVmcUrl || null;
    for (const url of [bimiLogoUrl, bimiVmcUrl]) {
      if (url && new URL(url).protocol !== 'https:') return NextResponse.json({ error: 'Les URL BIMI doivent utiliser HTTPS.' }, { status: 422 });
    }
    const domain = await prisma.sendingDomain.create({
      data: {
        domain: domainName,
        trackingDomain,
        manualDkimRecords: manualDkim.length ? manualDkim as unknown as Prisma.InputJsonValue : Prisma.JsonNull,
        bimiLogoUrl,
        bimiVmcUrl,
      },
    });
    let warning: string | undefined;
    if (provider === 'ses') {
      try {
        const identity = await ensureSesIdentity(domainName);
        if (identity.configured) {
          await prisma.sendingDomain.update({
            where: { id: domain.id },
            data: {
              dkimTokens: identity.tokens,
              sesVerificationStatus: identity.verificationStatus,
              sesDkimStatus: identity.dkimStatus,
              verifiedForSending: identity.verifiedForSending,
            },
          });
        } else warning = 'Configurez les identifiants Amazon SES pour générer les enregistrements DKIM.';
      } catch (error) {
        console.error('Unable to create SES identity:', error);
        warning = 'Amazon SES n’a pas pu être interrogé. Configurez SES ou relancez la vérification.';
      }
    }
    const saved = await prisma.sendingDomain.findUniqueOrThrow({ where: { id: domain.id } });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'sending-domain.created', entity: 'SendingDomain', entityId: domain.id } });
    return NextResponse.json({ domain: buildDomainView(saved), warning }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Ce domaine est déjà enregistré.' }, { status: 409 });
    }
    if (error instanceof Error && /domaine|DKIM|sous-domaine/i.test(error.message)) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error('Failed to create sending domain:', error);
    return NextResponse.json({ error: 'Impossible d’ajouter le domaine.' }, { status: 500 });
  }
}
