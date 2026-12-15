import { createHash, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { domainFromEmail } from '@/lib/domains';
import { getProviderConfiguration, isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';
import { isValidEmail, normalizeEmail } from '@/lib/contacts';
import { sendSenderVerificationEmail } from '@/lib/email/send-verification';
import { requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';

const schema = z.object({
  displayName: z.string().trim().min(1).max(120).refine((value) => !/[\u0000-\u001f\u007f]/.test(value), 'Nom invalide.'),
  email: z.string().trim().email().max(320),
  replyTo: z.string().trim().email().max(320).optional().or(z.literal('')),
});

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez le nom et l’adresse e-mail de l’expéditeur.' }, { status: 422 });
  const domain = await prisma.sendingDomain.findUnique({ where: { id: id } });
  if (!domain) return NextResponse.json({ error: 'Domaine introuvable.' }, { status: 404 });
  if (!isDomainVerifiedForCurrentProvider(domain)) return NextResponse.json({ error: 'Vérifiez d’abord le domaine et ses enregistrements DNS requis avec le fournisseur actif.' }, { status: 409 });
  const providerConfig = getProviderConfiguration();
  if (!providerConfig.configured) return NextResponse.json({ error: `Le fournisseur ${providerConfig.provider.toUpperCase()} n’est pas entièrement configuré.` }, { status: 409 });
  const email = normalizeEmail(parsed.data.email);
  const replyTo = parsed.data.replyTo ? normalizeEmail(parsed.data.replyTo) : null;
  if (!isValidEmail(email)) return NextResponse.json({ error: 'Format d’adresse e-mail invalide.' }, { status: 422 });
  try {
    if (!providerConfig.senderVerificationFrom || domainFromEmail(providerConfig.senderVerificationFrom) !== domain.domain) {
      return NextResponse.json({ error: `Configurez une adresse de confirmation que vous contrôlez sur ${domain.domain}.` }, { status: 409 });
    }
    if (domainFromEmail(email) !== domain.domain) return NextResponse.json({ error: `L’expéditeur doit appartenir au domaine ${domain.domain}.` }, { status: 422 });
    if (replyTo) {
      if (!isValidEmail(replyTo) || domainFromEmail(replyTo) !== domain.domain) return NextResponse.json({ error: 'La réponse doit utiliser une adresse valide du même domaine.' }, { status: 422 });
      const verifiedReplyTo = await prisma.senderIdentity.findFirst({ where: { email: replyTo, domainId: domain.id, status: 'VERIFIED' } });
      if (!verifiedReplyTo) return NextResponse.json({ error: 'L’adresse de réponse doit d’abord être vérifiée comme identité expéditeur.' }, { status: 422 });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Adresse e-mail invalide.' }, { status: 422 });
  }
  const token = randomBytes(32).toString('hex');
  const now = new Date();
  const sender = await prisma.senderIdentity.create({
    data: {
      domainId: domain.id,
      displayName: parsed.data.displayName,
      email,
      replyTo,
      verificationTokenHash: tokenHash(token),
      verificationExpiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      lastVerificationSentAt: now,
    },
  }).catch((error: unknown) => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
    throw error;
  });
  if (!sender) return NextResponse.json({ error: 'Cette adresse expéditeur existe déjà.' }, { status: 409 });
  let messageSent = false;
  try {
    await sendSenderVerificationEmail({ to: email, displayName: sender.displayName, domain: domain.domain, token });
    messageSent = true;
  } catch (error) {
    console.error('Sender verification email was not sent:', error);
  }
  await prisma.activityLog.create({ data: { actor: user.email, action: 'sender-identity.created', entity: 'SenderIdentity', entityId: sender.id } });
  const safeSender = {
    id: sender.id, domainId: sender.domainId, displayName: sender.displayName, email: sender.email,
    replyTo: sender.replyTo, status: sender.status, emailVerifiedAt: sender.emailVerifiedAt,
    verificationExpiresAt: sender.verificationExpiresAt, lastVerificationSentAt: sender.lastVerificationSentAt,
    createdAt: sender.createdAt, updatedAt: sender.updatedAt,
  };
  return NextResponse.json({
    sender: safeSender,
    messageSent,
    message: messageSent
      ? 'E-mail de confirmation envoyé. Le lien expire dans 24 heures.'
      : 'Identité créée, mais le message de confirmation n’a pas pu être envoyé. Vérifiez le fournisseur et relancez l’envoi.',
  }, { status: 201 });
}
