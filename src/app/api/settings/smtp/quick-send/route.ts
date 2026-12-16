import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { decryptSecret } from '@/lib/security';
import { formatSmtpError, getEnvSmtpTransport, sendQuickSmtpEmail } from '@/lib/email/smtp-accounts';
import { resolveVpnProxyForAccount } from '@/lib/network/vpn-store';
import type { ResolvedProxyTarget } from '@/lib/network/vpn-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const quickSendSchema = z.object({
  accountId: z.string().trim().max(128).optional().default('env'),
  to: z.string().trim().toLowerCase().email('Adresse destinataire invalide.').max(320),
  subject: z.string().trim().min(2, 'Objet requis.').max(255),
  bodyText: z.string().trim().min(2, 'Message requis.').max(15_000),
});

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = quickSendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Champs invalides.' }, { status: 422 });
  }
  const { accountId, to, subject, bodyText } = parsed.data;

  try {
    let transport: { host: string; port: number; username: string; password: string; fromEmail: string; fromName: string; replyTo?: string | null; proxy?: ResolvedProxyTarget | null } | null = null;
    if (accountId && accountId !== 'env') {
      const account = await prisma.smtpAccount.findUnique({ where: { id: accountId } });
      if (!account || !account.isEnabled) {
        return NextResponse.json({ error: 'Compte SMTP introuvable ou désactivé.' }, { status: 404 });
      }
      const { proxy } = await resolveVpnProxyForAccount({
        fromEmail: account.fromEmail,
        host: account.host,
        providerPreset: account.providerPreset,
        vpnMode: (account as { vpnMode?: string }).vpnMode ?? 'auto',
      });
      transport = {
        host: account.host,
        port: account.port,
        username: account.username,
        password: decryptSecret(account.encryptedPassword),
        fromEmail: account.fromEmail,
        fromName: account.fromName,
        replyTo: account.replyTo,
        proxy,
      };
    } else {
      transport = getEnvSmtpTransport();
      if (!transport) {
        const first = await prisma.smtpAccount.findFirst({ where: { isEnabled: true }, orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }] });
        if (first) {
          const { proxy } = await resolveVpnProxyForAccount({
            fromEmail: first.fromEmail,
            host: first.host,
            providerPreset: first.providerPreset,
            vpnMode: (first as { vpnMode?: string }).vpnMode ?? 'auto',
          });
          transport = {
            host: first.host,
            port: first.port,
            username: first.username,
            password: decryptSecret(first.encryptedPassword),
            fromEmail: first.fromEmail,
            fromName: first.fromName,
            replyTo: first.replyTo,
            proxy,
          };
        }
      }
    }

    if (!transport) {
      return NextResponse.json({ error: 'Aucun compte SMTP actif. Ajoutez un compte Gmail, Outlook, Mailjet ou Amazon SES ci-dessous.' }, { status: 400 });
    }

    await sendQuickSmtpEmail({ ...transport, to, subject, bodyText });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'email.quick_sent', entity: 'SmtpAccount', entityId: accountId !== 'env' ? accountId : 'env', metadata: { from: transport.fromEmail, to, subject } },
    });
    return NextResponse.json({ ok: true, from: transport.fromEmail, to });
  } catch (error) {
    return NextResponse.json({ error: formatSmtpError(error) }, { status: 502 });
  }
}
