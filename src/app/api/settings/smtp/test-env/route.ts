import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser, unauthorized } from '@/lib/api';
import { formatSmtpError, sendTestSmtpEmail } from '@/lib/email/smtp-accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const bodySchema = z.object({ to: z.string().trim().email().max(320).optional() }).strict();

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Adresse de destination invalide.' }, { status: 422 });
  const to = (parsed.data.to || user.email).trim().toLowerCase();

  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT);
  const username = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD;
  const fromEmail = process.env.SMTP_FROM_EMAIL?.trim().toLowerCase();

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !username || !password || !fromEmail) {
    return NextResponse.json({ error: 'Les variables SMTP de Vercel sont incomplètes.' }, { status: 409 });
  }

  try {
    await sendTestSmtpEmail({
      host,
      port,
      username,
      password,
      fromEmail,
      fromName: 'Assurialis',
      to,
    });
    return NextResponse.json({ ok: true, to, message: `E-mail de test envoyé depuis ${fromEmail} vers ${to}.` });
  } catch (error) {
    return NextResponse.json({ error: formatSmtpError(error) }, { status: 502 });
  }
}
