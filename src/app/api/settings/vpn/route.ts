import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { decryptSecret, encryptSecret } from '@/lib/security';
import {
  DEFAULT_BYPASS_DOMAINS,
  isSafeApiEndpoint,
  isSafeProxyHost,
  normalizeDomainList,
  shouldUseVpnForAccount,
  TRUSTED_PROVIDER_GROUPS,
  verifyVpnCandidate,
  VPN_PROVIDER_PRESETS,
  vpnConfigSaveSchema,
} from '@/lib/network/vpn-proxy';
import {
  getRawVpnConfig,
  getSafeVpnConfig,
  saveVpnConfigRow,
  toSafeVpnConfig,
  updateVpnConfigRow,
} from '@/lib/network/vpn-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const [config, accounts] = await Promise.all([
    getSafeVpnConfig(),
    prisma.smtpAccount
      .findMany({
        orderBy: [{ isDefault: 'desc' }, { isEnabled: 'desc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          label: true,
          fromEmail: true,
          host: true,
          providerPreset: true,
          isEnabled: true,
          vpnMode: true,
        },
      })
      .catch(() => [] as Array<{
        id: string;
        label: string;
        fromEmail: string;
        host: string;
        providerPreset: string;
        isEnabled: boolean;
        vpnMode?: string;
      }>),
  ]);

  const routingPreview = accounts.map((acc) => {
    const decision = shouldUseVpnForAccount(config, {
      fromEmail: acc.fromEmail,
      host: acc.host,
      providerPreset: acc.providerPreset,
      vpnMode: acc.vpnMode ?? 'auto',
    });
    return {
      id: acc.id,
      label: acc.label,
      fromEmail: acc.fromEmail,
      host: acc.host,
      providerPreset: acc.providerPreset,
      isEnabled: acc.isEnabled,
      vpnMode: acc.vpnMode ?? 'auto',
      ...decision,
    };
  });

  return NextResponse.json(
    {
      config,
      presets: VPN_PROVIDER_PRESETS,
      defaultBypassDomains: DEFAULT_BYPASS_DOMAINS,
      trustedGroups: TRUSTED_PROVIDER_GROUPS,
      routingPreview,
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

export async function PUT(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const parsed = vpnConfigSaveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Paramètres VPN/Proxy invalides.' },
      { status: 422 },
    );
  }

  const data = parsed.data;
  const existing = await getRawVpnConfig();
  const bypassDomains = normalizeDomainList(data.bypassDomains);

  const apiEndpointClean = data.apiEndpoint?.trim() || null;
  if (apiEndpointClean && !isSafeApiEndpoint(apiEndpointClean)) {
    return NextResponse.json(
      { error: 'URL d’API invalide : HTTPS obligatoire et hôte public uniquement.' },
      { status: 422 },
    );
  }

  const proxyHostClean = data.proxyHost?.trim().toLowerCase() || null;
  if (proxyHostClean && !isSafeProxyHost(proxyHostClean)) {
    return NextResponse.json(
      { error: 'Hôte proxy invalide ou adresse privée interdite.' },
      { status: 422 },
    );
  }

  const proxyPortNum =
    typeof data.proxyPort === 'number' && Number.isInteger(data.proxyPort) ? data.proxyPort : null;

  const newToken = data.apiToken && data.apiToken.trim().length > 0 ? data.apiToken.trim() : null;
  const newProxyPw = data.proxyPassword && data.proxyPassword.length > 0 ? data.proxyPassword : null;

  let existingToken: string | null = null;
  if (!newToken && existing?.encryptedApiToken) {
    try { existingToken = decryptSecret(existing.encryptedApiToken); } catch { existingToken = null; }
  }
  let existingProxyPw: string | null = null;
  if (!newProxyPw && existing?.encryptedProxyPassword) {
    try { existingProxyPw = decryptSecret(existing.encryptedProxyPassword); } catch { existingProxyPw = null; }
  }

  const effectiveToken = newToken ?? existingToken;
  const effectiveProxyPw = newProxyPw ?? existingProxyPw;

  const credentialsChanged = Boolean(
    newToken ||
    newProxyPw ||
    (existing && (
      data.providerPreset !== existing.providerPreset ||
      data.mode !== existing.mode ||
      (apiEndpointClean ?? null) !== (existing.apiEndpoint ?? null) ||
      (proxyHostClean ?? null) !== (existing.proxyHost ?? null) ||
      (proxyPortNum ?? null) !== (existing.proxyPort ?? null) ||
      (data.proxyUsername?.trim() || null) !== (existing.proxyUsername ?? null)
    )),
  );

  let enabled = existing?.enabled ?? false;
  let lastTestedAt = existing?.lastTestedAt ?? null;
  let lastExitIp = existing?.lastExitIp ?? null;
  let lastLatencyMs = existing?.lastLatencyMs ?? null;
  let lastTestError = existing?.lastTestError ?? null;
  let resolvedProxyHost = proxyHostClean;
  let resolvedProxyPort = proxyPortNum;
  let resolvedProxyUsername = data.proxyUsername?.trim() || null;
  let resolvedProxyPasswordEnc = newProxyPw
    ? encryptSecret(newProxyPw)
    : (existing?.encryptedProxyPassword ?? null);
  let warning: string | null = null;

  if (data.verifyAndActivate) {
    try {
      const check = await verifyVpnCandidate({
        providerPreset: data.providerPreset,
        mode: data.mode,
        apiEndpoint: apiEndpointClean,
        apiToken: effectiveToken,
        proxyHost: proxyHostClean,
        proxyPort: proxyPortNum,
        proxyUsername: resolvedProxyUsername,
        proxyPassword: effectiveProxyPw,
        timeoutMs: 10_000,
      });
      enabled = true;
      lastTestedAt = new Date();
      lastExitIp = check.exitIp;
      lastLatencyMs = check.latencyMs;
      lastTestError = null;
      warning = check.warning;

      if (data.mode === 'api_token' && check.resolvedProxy) {
        resolvedProxyHost = check.resolvedProxy.host;
        resolvedProxyPort = check.resolvedProxy.port;
        resolvedProxyUsername = check.resolvedProxy.username ?? resolvedProxyUsername;
        if (check.resolvedProxy.password) {
          resolvedProxyPasswordEnc = encryptSecret(check.resolvedProxy.password);
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Échec de vérification VPN/Proxy.';
      return NextResponse.json(
        { error: errMsg, verified: false },
        { status: 502 },
      );
    }
  } else if (credentialsChanged) {
    enabled = false;
    lastTestedAt = null;
    lastExitIp = null;
    lastLatencyMs = null;
    lastTestError = null;
  }

  try {
    const saved = await saveVpnConfigRow({
      enabled,
      providerPreset: data.providerPreset,
      mode: data.mode,
      apiEndpoint: apiEndpointClean,
      encryptedApiToken: newToken ? encryptSecret(newToken) : (existing?.encryptedApiToken ?? null),
      proxyHost: resolvedProxyHost,
      proxyPort: resolvedProxyPort,
      proxyUsername: resolvedProxyUsername,
      encryptedProxyPassword: resolvedProxyPasswordEnc,
      routingPolicy: data.routingPolicy,
      bypassDomains: bypassDomains.length > 0 ? bypassDomains : DEFAULT_BYPASS_DOMAINS,
      lastTestedAt,
      lastExitIp,
      lastLatencyMs,
      lastTestError,
    });

    await prisma.activityLog.create({
      data: {
        actor: user.email,
        action: enabled ? 'vpn-proxy.activated' : 'vpn-proxy.saved_inactive',
        entity: 'VpnProxyConfig',
        entityId: 'default',
        metadata: {
          providerPreset: saved.providerPreset,
          mode: saved.mode,
          routingPolicy: saved.routingPolicy,
          bypassCount: saved.bypassDomains.length,
          exitIp: saved.lastExitIp,
        },
      },
    });

    return NextResponse.json({
      ok: true,
      config: toSafeVpnConfig(saved),
      verified: Boolean(data.verifyAndActivate),
      warning,
      message: data.verifyAndActivate
        ? `VPN / Proxy vérifié et activé${lastExitIp ? ` (IP : ${lastExitIp})` : ''}.`
        : 'Configuration VPN / Proxy enregistrée (inactive tant que non vérifiée).',
    });
  } catch (err) {
    console.error('VPN config save failed:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Impossible d’enregistrer la configuration VPN / Proxy.' },
      { status: 500 },
    );
  }
}

const toggleSchema = z.object({ enabled: z.boolean() }).strict();

export async function PATCH(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const parsed = toggleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Requête invalide.' }, { status: 422 });
  }

  const existing = await getRawVpnConfig();
  if (!existing) {
    return NextResponse.json(
      { error: 'Aucune configuration VPN / Proxy enregistrée. Saisissez d’abord votre token ou proxy.' },
      { status: 404 },
    );
  }

  if (!parsed.data.enabled) {
    const updated = await updateVpnConfigRow({ enabled: false });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'vpn-proxy.disabled', entity: 'VpnProxyConfig', entityId: 'default' },
    });
    return NextResponse.json({
      ok: true,
      config: toSafeVpnConfig(updated),
      message: 'VPN / Proxy désactivé — toutes les adresses utilisent désormais la connexion directe.',
    });
  }

  // Activating requires live verification first!
  let apiToken: string | null = null;
  let proxyPassword: string | null = null;
  if (existing.encryptedApiToken) {
    try { apiToken = decryptSecret(existing.encryptedApiToken); } catch { apiToken = null; }
  }
  if (existing.encryptedProxyPassword) {
    try { proxyPassword = decryptSecret(existing.encryptedProxyPassword); } catch { proxyPassword = null; }
  }

  const now = new Date();
  try {
    const check = await verifyVpnCandidate({
      providerPreset: existing.providerPreset,
      mode: (existing.mode as 'api_token' | 'socks5' | 'http' | 'https') || 'api_token',
      apiEndpoint: existing.apiEndpoint,
      apiToken,
      proxyHost: existing.proxyHost,
      proxyPort: existing.proxyPort,
      proxyUsername: existing.proxyUsername,
      proxyPassword,
      timeoutMs: 10_000,
    });

    const patchData: Record<string, unknown> = {
      enabled: true,
      lastTestedAt: now,
      lastExitIp: check.exitIp,
      lastLatencyMs: check.latencyMs,
      lastTestError: null,
    };
    if (existing.mode === 'api_token' && check.resolvedProxy) {
      patchData.proxyHost = check.resolvedProxy.host;
      patchData.proxyPort = check.resolvedProxy.port;
      patchData.proxyUsername = check.resolvedProxy.username ?? existing.proxyUsername;
      if (check.resolvedProxy.password) {
        patchData.encryptedProxyPassword = encryptSecret(check.resolvedProxy.password);
      }
    }

    const updated = await updateVpnConfigRow(patchData);
    await prisma.activityLog.create({
      data: {
        actor: user.email,
        action: 'vpn-proxy.enabled',
        entity: 'VpnProxyConfig',
        entityId: 'default',
        metadata: { exitIp: check.exitIp, latencyMs: check.latencyMs },
      },
    });
    return NextResponse.json({
      ok: true,
      config: toSafeVpnConfig(updated),
      warning: check.warning,
      message: check.message,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Échec du test VPN / Proxy.';
    const updated = await updateVpnConfigRow({
      enabled: false,
      lastTestedAt: now,
      lastTestError: message.slice(0, 390),
    });
    return NextResponse.json(
      { ok: false, error: message, config: toSafeVpnConfig(updated) },
      { status: 502 },
    );
  }
}
