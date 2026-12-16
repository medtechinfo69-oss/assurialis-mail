import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/security';
import {
  DEFAULT_BYPASS_DOMAINS,
  extractProxyFromApiJson,
  isPresetSmtpBlocked,
  isSafeApiEndpoint,
  isSafeProxyHost,
  maskSecretPreview,
  shouldUseVpnForAccount,
  type ResolvedProxyTarget,
  type SafeVpnConfig,
} from '@/lib/network/vpn-proxy';

type RawVpnRow = {
  id: string;
  enabled: boolean;
  providerPreset: string;
  mode: string;
  apiEndpoint: string | null;
  encryptedApiToken: string | null;
  proxyHost: string | null;
  proxyPort: number | null;
  proxyUsername: string | null;
  encryptedProxyPassword: string | null;
  routingPolicy: string;
  bypassDomains: string[];
  lastTestedAt: Date | null;
  lastExitIp: string | null;
  lastLatencyMs: number | null;
  lastTestError: string | null;
  updatedAt: Date;
};

// Dynamic delegate helper so local typechecks work even before `prisma generate` runs on Vercel.
function vpnDelegate() {
  return (prisma as unknown as {
    vpnProxyConfig?: {
      findUnique: (args: { where: { id: string } }) => Promise<RawVpnRow | null>;
      upsert: (args: { where: { id: string }; create: Record<string, unknown>; update: Record<string, unknown> }) => Promise<RawVpnRow>;
      update: (args: { where: { id: string }; data: Record<string, unknown> }) => Promise<RawVpnRow>;
    };
  }).vpnProxyConfig;
}

export function defaultSafeVpnConfig(): SafeVpnConfig {
  return {
    enabled: false,
    providerPreset: 'custom_socks5',
    mode: 'api_token',
    apiEndpoint: null,
    proxyHost: null,
    proxyPort: null,
    proxyUsername: null,
    routingPolicy: 'other_only',
    bypassDomains: DEFAULT_BYPASS_DOMAINS,
    lastTestedAt: null,
    lastExitIp: null,
    lastLatencyMs: null,
    lastTestError: null,
    hasApiToken: false,
    apiTokenPreview: null,
    hasProxyPassword: false,
    updatedAt: null,
  };
}

export function toSafeVpnConfig(row: RawVpnRow | null): SafeVpnConfig {
  if (!row) return defaultSafeVpnConfig();
  let apiTokenPreview: string | null = null;
  if (row.encryptedApiToken) {
    try {
      apiTokenPreview = maskSecretPreview(decryptSecret(row.encryptedApiToken));
    } catch {
      apiTokenPreview = '••••••';
    }
  }
  return {
    enabled: row.enabled,
    providerPreset: row.providerPreset,
    mode: row.mode,
    apiEndpoint: row.apiEndpoint,
    proxyHost: row.proxyHost,
    proxyPort: row.proxyPort,
    proxyUsername: row.proxyUsername,
    routingPolicy: row.routingPolicy,
    bypassDomains: row.bypassDomains?.length ? row.bypassDomains : DEFAULT_BYPASS_DOMAINS,
    lastTestedAt: row.lastTestedAt ? row.lastTestedAt.toISOString() : null,
    lastExitIp: row.lastExitIp,
    lastLatencyMs: row.lastLatencyMs,
    lastTestError: row.lastTestError,
    hasApiToken: Boolean(row.encryptedApiToken),
    apiTokenPreview,
    hasProxyPassword: Boolean(row.encryptedProxyPassword),
    updatedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
  };
}

export async function getRawVpnConfig(): Promise<RawVpnRow | null> {
  const delegate = vpnDelegate();
  if (!delegate) return null;
  try {
    return await delegate.findUnique({ where: { id: 'default' } });
  } catch {
    return null;
  }
}

export async function getSafeVpnConfig(): Promise<SafeVpnConfig> {
  return toSafeVpnConfig(await getRawVpnConfig());
}

export async function saveVpnConfigRow(data: Record<string, unknown>): Promise<RawVpnRow> {
  const delegate = vpnDelegate();
  if (!delegate) {
    throw new Error('Client Prisma vpnProxyConfig non généré. Exécutez prisma migrate deploy && prisma generate.');
  }
  return delegate.upsert({
    where: { id: 'default' },
    create: { id: 'default', ...data },
    update: data,
  });
}

export async function updateVpnConfigRow(data: Record<string, unknown>): Promise<RawVpnRow> {
  const delegate = vpnDelegate();
  if (!delegate) {
    throw new Error('Client Prisma vpnProxyConfig non généré.');
  }
  return delegate.update({
    where: { id: 'default' },
    data,
  });
}

export async function resolveProxyFromRow(row: RawVpnRow | null): Promise<ResolvedProxyTarget | null> {
  if (!row) return null;

  // Prefer explicit host/port if present (cached from API or entered directly)
  if (row.mode !== 'api_token' && row.proxyHost && row.proxyPort && isSafeProxyHost(row.proxyHost)) {
    let password: string | undefined;
    if (row.encryptedProxyPassword) {
      try { password = decryptSecret(row.encryptedProxyPassword); } catch { password = undefined; }
    }
    const protocol: 'socks5' | 'http' | 'https' =
      row.mode === 'http' ? 'http' : row.mode === 'https' ? 'https' : 'socks5';
    return {
      protocol,
      host: row.proxyHost.trim(),
      port: row.proxyPort,
      username: row.proxyUsername?.trim() || undefined,
      password,
      providerPreset: row.providerPreset,
      smtpCompatible: !isPresetSmtpBlocked(row.providerPreset),
    };
  }

  // If API token mode, check cached proxy host first or fetch from endpoint
  if (row.mode === 'api_token') {
    if (row.proxyHost && row.proxyPort && isSafeProxyHost(row.proxyHost)) {
      let password: string | undefined;
      if (row.encryptedProxyPassword) {
        try { password = decryptSecret(row.encryptedProxyPassword); } catch { password = undefined; }
      }
      return {
        protocol: row.providerPreset === 'webshare' ? 'http' : 'socks5',
        host: row.proxyHost.trim(),
        port: row.proxyPort,
        username: row.proxyUsername?.trim() || undefined,
        password,
        providerPreset: row.providerPreset,
        smtpCompatible: !isPresetSmtpBlocked(row.providerPreset),
      };
    }

    if (row.apiEndpoint && row.encryptedApiToken && isSafeApiEndpoint(row.apiEndpoint)) {
      try {
        const token = decryptSecret(row.encryptedApiToken);
        const res = await fetch(row.apiEndpoint, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: row.providerPreset === 'webshare' ? `Token ${token}` : `Bearer ${token}`,
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return null;
        const json = (await res.json().catch(() => null)) as unknown;
        return extractProxyFromApiJson(json, row.providerPreset).proxy;
      } catch {
        return null;
      }
    }
  }

  return null;
}

export async function resolveVpnProxyForAccount(account: {
  fromEmail: string;
  host: string;
  providerPreset?: string | null;
  vpnMode?: string | null;
}): Promise<{
  proxy: ResolvedProxyTarget | null;
  decision: { useVpn: boolean; reason: string; badge: 'vpn' | 'direct_excluded' | 'direct_off' };
}> {
  const row = await getRawVpnConfig();
  const decision = shouldUseVpnForAccount(row, account);
  if (!decision.useVpn || !row) {
    return { proxy: null, decision };
  }
  const proxy = await resolveProxyFromRow(row);
  if (!proxy) {
    return {
      proxy: null,
      decision: {
        useVpn: false,
        reason: 'VPN actif mais aucun endpoint proxy valide n’est résolu — vérifiez votre configuration.',
        badge: 'direct_off',
      },
    };
  }
  if (!proxy.smtpCompatible) {
    throw new Error(
      `Le fournisseur VPN/Proxy actif (${proxy.providerPreset}) bloque les ports SMTP 25/465/587. Passez ce compte en « Jamais / Direct » ou utilisez un VPS SOCKS5/HTTP dédié.`,
    );
  }
  return { proxy, decision };
}
