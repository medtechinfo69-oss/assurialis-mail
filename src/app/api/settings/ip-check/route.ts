import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { getEnvSmtpStatus } from '@/lib/email/smtp-accounts';
import { fetchExitIpThroughProxy, shouldUseVpnForAccount } from '@/lib/network/vpn-proxy';
import { getRawVpnConfig, resolveProxyFromRow } from '@/lib/network/vpn-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

async function fetchPublicIp(): Promise<{ ip: string | null; provider: string | null }> {
  const sources: Array<{ url: string; name: string; parse: (txt: string) => string | null }> = [
    {
      url: 'https://api.ipify.org?format=json',
      name: 'ipify',
      parse: (txt) => {
        try {
          const parsed = JSON.parse(txt) as { ip?: unknown };
          return typeof parsed.ip === 'string' && parsed.ip.length <= 45 ? parsed.ip : null;
        } catch {
          return null;
        }
      },
    },
    {
      url: 'https://ifconfig.me/ip',
      name: 'ifconfig.me',
      parse: (txt) => {
        const ip = txt.trim();
        return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null;
      },
    },
  ];
  for (const src of sources) {
    try {
      const res = await fetch(src.url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const ip = src.parse(await res.text());
      if (ip) return { ip, provider: src.name };
    } catch {
      // Try next public IP endpoint.
    }
  }
  return { ip: null, provider: null };
}

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const [ipInfo, enabledAccounts, vpnRow] = await Promise.all([
    fetchPublicIp(),
    prisma.smtpAccount
      .findMany({
        where: { isEnabled: true },
        orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
        select: { id: true, label: true, host: true, port: true, fromEmail: true, providerPreset: true, vpnMode: true },
      })
      .catch(() => [] as Array<{
        id: string;
        label: string;
        host: string;
        port: number;
        fromEmail: string;
        providerPreset: string;
        vpnMode?: string;
      }>),
    getRawVpnConfig(),
  ]);

  let vpnExitIp: string | null = null;
  let vpnLatencyMs: number | null = null;
  let vpnError: string | null = null;
  if (vpnRow?.enabled) {
    try {
      const resolved = await resolveProxyFromRow(vpnRow);
      if (resolved) {
        const viaProxy = await fetchExitIpThroughProxy(resolved, 7000);
        vpnExitIp = viaProxy.ip;
        vpnLatencyMs = viaProxy.latencyMs;
      } else {
        vpnExitIp = vpnRow.lastExitIp ?? null;
        vpnError = 'Aucun endpoint proxy actif résolu.';
      }
    } catch (err) {
      vpnError = err instanceof Error ? err.message : 'Erreur lors du test du tunnel VPN / Proxy.';
    }
  }

  const env = getEnvSmtpStatus();
  const activeRelays = enabledAccounts.map((a) => {
    const decision = shouldUseVpnForAccount(vpnRow, {
      fromEmail: a.fromEmail,
      host: a.host,
      providerPreset: a.providerPreset,
      vpnMode: a.vpnMode ?? 'auto',
    });
    return {
      id: a.id,
      label: a.label,
      fromEmail: a.fromEmail,
      host: a.host,
      port: a.port,
      preset: a.providerPreset,
      vpnDecision: decision,
      senderIpOwner:
        /gmail/i.test(a.host)
          ? 'Google (IP gérée par Gmail — exclu du VPN pour éviter les blocages)'
          : /outlook|office365/i.test(a.host)
            ? 'Microsoft (IP gérée par Outlook — exclu du VPN)'
            : /yahoo/i.test(a.host)
              ? 'Yahoo Mail (exclu du VPN)'
              : /mailjet/i.test(a.host)
                ? 'Mailjet UE (IP distincte de Gmail)'
                : /mailgun/i.test(a.host)
                  ? 'Mailgun EU (IP dédiée/mutualisée UE)'
                  : /sendgrid/i.test(a.host)
                    ? 'SendGrid / Twilio'
                    : /amazonaws/i.test(a.host)
                      ? 'Amazon SES (IP mutualisée ou dédiée AWS)'
                      : /scw\.cloud/i.test(a.host)
                        ? 'Scaleway TEM (France / UE)'
                        : /smtp2go/i.test(a.host)
                          ? 'SMTP2GO'
                          : /mailtrap/i.test(a.host)
                            ? 'Mailtrap'
                            : /zeptomail/i.test(a.host)
                              ? 'Zoho ZeptoMail'
                              : `Relais SMTP externe (${a.host})`,
    };
  });

  return NextResponse.json(
    {
      checkedAt: new Date().toISOString(),
      serverRegion: process.env.VERCEL_REGION || 'local',
      outboundIp: ipInfo.ip,
      ipSource: ipInfo.provider,
      vpnEnabled: Boolean(vpnRow?.enabled),
      vpnExitIp,
      vpnLatencyMs,
      vpnError,
      envSmtpHost: env.host,
      envFromEmail: env.fromEmail,
      activeRelays,
      vpnSupportedOnServerless: false,
      note:
        'Routage conditionnel actif via Proxy/Tunnel (SOCKS5 / HTTP CONNECT / API Token) : Gmail, Outlook, Yahoo et iCloud restent en direct, tandis que vos autres serveurs SMTP passent par le tunnel configuré.',
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
