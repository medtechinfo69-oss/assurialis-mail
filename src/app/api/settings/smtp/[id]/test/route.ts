import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { decryptSecret } from '@/lib/security';
import { formatTwilioCommsEmailError, sendTwilioCommsEmail } from '@/lib/email/twilio-comms';
import { formatSmtpError, isSmtpAuthOrConnectError, sendTestSmtpEmail, toSafeSmtpAccount } from '@/lib/email/smtp-accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type RouteContext = { params: Promise<{ id: string }> };
const bodySchema = z.object({ to: z.string().trim().email().max(320).optional() }).strict();

export async function POST(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Adresse de destination invalide.' }, { status: 422 });
  const to = (parsed.data.to || user.email).trim().toLowerCase();

  const account = await prisma.smtpAccount.findUnique({ where: { id } });
  if (!account) return NextResponse.json({ error: 'Compte SMTP introuvable.' }, { status: 404 });

  let password: string;
  try {
    password = decryptSecret(account.encryptedPassword);
  } catch {
    return NextResponse.json({ error: 'Impossible de déchiffrer le mot de passe stocké. Réenregistrez ce compte.' }, { status: 500 });
  }

  const now = new Date();
  try {
    if (account.providerPreset === 'twilio_email') {
      await sendTwilioCommsEmail({
        accountSid: account.username,
        authToken: password,
        fromEmail: account.fromEmail,
        fromName: account.fromName,
        to,
        subject: 'Test Twilio Comms Email · Assurialis Mail',
        text: 'Cet e-mail confirme que votre compte Twilio Comms Email peut envoyer depuis Assurialis Mail.',
        html: '<p><strong>Test Twilio Comms Email réussi.</strong></p><p>Votre expéditeur peut envoyer des e-mails depuis Assurialis Mail.</p>',
      });
    } else {
      await sendTestSmtpEmail({
        host: account.host,
        port: account.port,
        username: account.username,
        password,
        fromEmail: account.fromEmail,
        fromName: account.fromName,
        replyTo: account.replyTo,
        to,
      });
    }
    const updated = await prisma.smtpAccount.update({
      where: { id },
      data: { isEnabled: true, lastTestedAt: now, lastTestError: null },
    });
    return NextResponse.json({
      ok: true,
      to,
      message: `E-mail de test envoyé à ${to}. Compte vérifié et actif.`,
      account: toSafeSmtpAccount(updated),
    });
  } catch (error) {
    const message = account.providerPreset === 'twilio_email'
      ? formatTwilioCommsEmailError(error, account.username)
      : formatSmtpError(error);
    const disable = isSmtpAuthOrConnectError(error);
    const updated = await prisma.smtpAccount.update({
      where: { id },
      data: {
        lastTestedAt: now,
        lastTestError: message.slice(0, 390),
        ...(disable ? { isEnabled: false } : {}),
      },
    });
    return NextResponse.json({ error: message, account: toSafeSmtpAccount(updated) }, { status: 502 });
  }
}
