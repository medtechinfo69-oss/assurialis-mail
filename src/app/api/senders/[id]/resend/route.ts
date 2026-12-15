import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getProviderConfiguration, isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';
import { domainFromEmail } from '@/lib/domains';
import { sendSenderVerificationEmail } from '@/lib/email/send-verification';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const sender = await prisma.senderIdentity.findUnique({ where: { id: id }, include: { domain: true } });
  if (!sender) return NextResponse.json({ error: 'Identité expéditeur introuvable.' }, { status: 404 });
  if (sender.status === 'VERIFIED') return NextResponse.json({ error: 'Cette adresse est déjà vérifiée.' }, { status: 409 });
  if (!isDomainVerifiedForCurrentProvider(sender.domain)) return NextResponse.json({ error: 'Vérifiez d’abord le domaine expéditeur avec le fournisseur actif.' }, { status: 409 });
  const providerConfig = getProviderConfiguration();
  if (!providerConfig.configured || !providerConfig.senderVerificationFrom) return NextResponse.json({ error: 'La configuration du fournisseur ou de l’adresse de confirmation est incomplète.' }, { status: 409 });
  try {
    if (domainFromEmail(providerConfig.senderVerificationFrom) !== sender.domain.domain) return NextResponse.json({ error: `L’adresse de confirmation doit appartenir à ${sender.domain.domain}.` }, { status: 409 });
  } catch {
    return NextResponse.json({ error: 'L’adresse de confirmation configurée est invalide.' }, { status: 409 });
  }
  const now = new Date();
  if (sender.lastVerificationSentAt && now.getTime() - sender.lastVerificationSentAt.getTime() < 60_000) {
    return NextResponse.json({ error: 'Veuillez patienter au moins une minute avant de renvoyer le message.' }, { status: 429 });
  }
  const token = randomBytes(32).toString('hex');
  await prisma.senderIdentity.update({
    where: { id: sender.id },
    data: {
      verificationTokenHash: tokenHash(token),
      verificationExpiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      lastVerificationSentAt: now,
    },
  });
  try {
    await sendSenderVerificationEmail({ to: sender.email, displayName: sender.displayName, domain: sender.domain.domain, token });
  } catch (error) {
    console.error('Sender verification resend failed:', error);
    return NextResponse.json({ error: 'Le message n’a pas pu être envoyé. Vérifiez la configuration SES/SMTP.' }, { status: 502 });
  }
  await prisma.activityLog.create({ data: { actor: user.email, action: 'sender-identity.verification-resent', entity: 'SenderIdentity', entityId: sender.id } });
  return NextResponse.json({ ok: true, message: 'Nouveau message envoyé. Le lien expire dans 24 heures.' });
}
