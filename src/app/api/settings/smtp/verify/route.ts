import { NextRequest, NextResponse } from 'next/server';
import { requireUser, unauthorized } from '@/lib/api';
import {
  formatSmtpError,
  smtpVerifySchema,
  verifySmtpCredentials,
} from '@/lib/email/smtp-accounts';
import { resolveVpnProxyForAccount } from '@/lib/network/vpn-store';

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

  const { host, port, username, password, providerPreset, fromEmail, vpnMode } = parsed.data;
  try {
    const { proxy, decision } = await resolveVpnProxyForAccount({
      fromEmail: fromEmail || `verify@${host}`,
      host,
      providerPreset: providerPreset ?? 'custom',
      vpnMode: vpnMode ?? 'auto',
    });
    const result = await verifySmtpCredentials({
      host,
      port,
      username,
      password,
      proxy,
      timeoutMs: 10_000,
    });
    return NextResponse.json({
      ok: true,
      latencyMs: result.latencyMs,
      tls: result.tls,
      routedViaProxy: result.routedViaProxy,
      routingReason: decision.reason,
      message: `Connexion et authentification réussies en ${result.latencyMs} ms (${result.routedViaProxy ? 'via VPN / Proxy' : 'connexion directe'}).`,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: formatSmtpError(error) },
      { status: 502 },
    );
  }
}
