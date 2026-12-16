import { NextRequest, NextResponse } from 'next/server';
import { requireUser, unauthorized } from '@/lib/api';
import {
  formatSmtpError,
  smtpVerifySchema,
  verifySmtpCredentials,
} from '@/lib/email/smtp-accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const parsed = smtpVerifySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? 'Paramètres SMTP invalides.';
    return NextResponse.json({ ok: false, error: first }, { status: 422 });
  }

  const { host, port, username, password } = parsed.data;
  try {
    const result = await verifySmtpCredentials({
      host,
      port,
      username,
      password,
      timeoutMs: 10_000,
    });
    return NextResponse.json({
      ok: true,
      latencyMs: result.latencyMs,
      tls: result.tls,
      message: `Connexion et authentification réussies en ${result.latencyMs} ms.`,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: formatSmtpError(error) },
      { status: 502 },
    );
  }
}
