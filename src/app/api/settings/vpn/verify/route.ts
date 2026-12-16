import { NextRequest, NextResponse } from 'next/server';
import { requireUser, unauthorized } from '@/lib/api';
import { decryptSecret } from '@/lib/security';
import { verifyVpnCandidate, vpnVerifyRequestSchema } from '@/lib/network/vpn-proxy';
import { getRawVpnConfig } from '@/lib/network/vpn-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const parsed = vpnVerifyRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Paramètres VPN/Proxy invalides.' },
      { status: 422 },
    );
  }

  const data = parsed.data;
  let apiToken = data.apiToken?.trim() || null;
  let proxyPassword = data.proxyPassword && data.proxyPassword.length > 0 ? data.proxyPassword : null;

  if (data.useSavedSecrets && (!apiToken || !proxyPassword)) {
    const existing = await getRawVpnConfig();
    if (!apiToken && existing?.encryptedApiToken) {
      try { apiToken = decryptSecret(existing.encryptedApiToken); } catch { apiToken = null; }
    }
    if (!proxyPassword && existing?.encryptedProxyPassword) {
      try { proxyPassword = decryptSecret(existing.encryptedProxyPassword); } catch { proxyPassword = null; }
    }
  }

  try {
    const result = await verifyVpnCandidate({
      providerPreset: data.providerPreset,
      mode: data.mode,
      apiEndpoint: data.apiEndpoint?.trim() || null,
      apiToken,
      proxyHost: data.proxyHost?.trim().toLowerCase() || null,
      proxyPort: typeof data.proxyPort === 'number' ? data.proxyPort : null,
      proxyUsername: data.proxyUsername?.trim() || null,
      proxyPassword,
      timeoutMs: 10_000,
    });

    return NextResponse.json({
      ok: true,
      exitIp: result.exitIp,
      latencyMs: result.latencyMs,
      smtpCompatible: result.smtpCompatible,
      detectedHost: result.resolvedProxy?.host ?? null,
      detectedPort: result.resolvedProxy?.port ?? null,
      detectedProtocol: result.resolvedProxy?.protocol ?? null,
      warning: result.warning,
      message: result.message,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Échec de connexion VPN / Proxy.' },
      { status: 502 },
    );
  }
}
