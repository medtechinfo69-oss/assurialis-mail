import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { getEnvSmtpStatus } from '@/lib/email/smtp-accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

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

  const [ipInfo, enabledAccounts] = await Promise.all([
    fetchPublicIp(),
    prisma.smtpAccount
      .findMany({
        where: { isEnabled: true },
        orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
        select: { id: true, label: true, host: true, port: true, fromEmail: true, providerPreset: true },
      })
      .catch(() => [] as Array<{ id: string; label: string; host: string; port: number; fromEmail: string; providerPreset: string }>),
  ]);

  const env = getEnvSmtpStatus();
  const activeRelays = enabledAccounts.map((a) => ({
    id: a.id,
    label: a.label,
    fromEmail: a.fromEmail,
    host: a.host,
    port: a.port,
    preset: a.providerPreset,
    senderIpOwner:
      /gmail/i.test(a.host)
        ? 'Google (IP gérée par Gmail — un VPN ne la change pas)'
        : /outlook|office365/i.test(a.host)
          ? 'Microsoft (IP gérée par Outlook)'
          : /yahoo/i.test(a.host)
            ? 'Yahoo Mail'
            : /brevo|sendinblue/i.test(a.host)
              ? 'Brevo (pool d’IP dédié/mutualisé distinct de Gmail)'
              : /amazonaws/i.test(a.host)
                ? 'Amazon SES (IP mutualisée ou dédiée AWS)'
                : `Relais SMTP externe (${a.host})`,
  }));

  return NextResponse.json(
    {
      checkedAt: new Date().toISOString(),
      serverRegion: process.env.VERCEL_REGION || 'local',
      outboundIp: ipInfo.ip,
      ipSource: ipInfo.provider,
      envSmtpHost: env.host,
      envFromEmail: env.fromEmail,
      activeRelays,
      vpnSupportedOnServerless: false,
      note:
        'Sur Vercel serverless, aucun tunnel VPN OS (WireGuard/OpenVPN) ne peut être monté. Pour changer réellement l’IP vue par vos destinataires, utilisez un relais SMTP distinct (Brevo, Amazon SES IP dédiée, Resend, Mailgun).',
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
