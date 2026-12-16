import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { encryptSecret } from '@/lib/security';
import {
  formatSmtpError,
  getEnvSmtpStatus,
  SMTP_PRESETS,
  smtpAccountCreateSchema,
  toSafeSmtpAccount,
  verifySmtpCredentials,
} from '@/lib/email/smtp-accounts';
import { resolveVpnProxyForAccount } from '@/lib/network/vpn-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const accounts = await prisma.smtpAccount.findMany({
      orderBy: [{ isDefault: 'desc' }, { isEnabled: 'desc' }, { createdAt: 'desc' }],
    });
    return NextResponse.json(
      {
        envStatus: getEnvSmtpStatus(),
        accounts: accounts.map(toSafeSmtpAccount),
        presets: SMTP_PRESETS,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    console.error('SMTP settings load failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({
      error: 'Impossible de charger les comptes SMTP. Vérifiez la migration de base de données.',
      envStatus: getEnvSmtpStatus(),
      accounts: [],
      presets: SMTP_PRESETS,
    }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = smtpAccountCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? 'Vérifiez les champs du compte SMTP.';
    return NextResponse.json({ error: first }, { status: 422 });
  }
  const data = parsed.data;
  const shouldVerify = Boolean(data.verifyAndActivate || data.isEnabled);
  let verified = false;
  let latencyMs: number | null = null;
  let verifiedAt: Date | null = null;

  if (shouldVerify) {
    try {
      const { proxy } = await resolveVpnProxyForAccount({
        fromEmail: data.fromEmail,
        host: data.host,
        providerPreset: data.providerPreset,
        vpnMode: data.vpnMode ?? 'auto',
      });
      const check = await verifySmtpCredentials({
        host: data.host,
        port: data.port,
        username: data.username,
        password: data.password,
        proxy,
        timeoutMs: 10_000,
      });
      verified = true;
      latencyMs = check.latencyMs;
      verifiedAt = new Date();
    } catch (error) {
      return NextResponse.json(
        {
          error: formatSmtpError(error),
          verified: false,
        },
        { status: 502 },
      );
    }
  }

  try {
    const encryptedPassword = encryptSecret(data.password);
    const created = await prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.smtpAccount.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      return tx.smtpAccount.create({
        data: {
          label: data.label,
          providerPreset: data.providerPreset,
          host: data.host,
          port: data.port,
          username: data.username,
          encryptedPassword,
          fromEmail: data.fromEmail,
          fromName: data.fromName,
          replyTo: data.replyTo || null,
          dailyLimit: data.dailyLimit,
          isDefault: data.isDefault,
          isEnabled: verified,
          vpnMode: data.vpnMode ?? 'auto',
          lastTestedAt: verifiedAt,
          lastTestError: null,
        } as Prisma.SmtpAccountCreateInput,
      });
    });
    await prisma.activityLog.create({
      data: {
        actor: user.email,
        action: verified ? 'smtp-account.created_active' : 'smtp-account.created_inactive',
        entity: 'SmtpAccount',
        entityId: created.id,
        metadata: { fromEmail: created.fromEmail, host: created.host, port: created.port, verified },
      },
    });
    return NextResponse.json({ account: toSafeSmtpAccount(created), verified, latencyMs }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Un compte SMTP existe déjà pour cette adresse expéditeur.' }, { status: 409 });
    }
    console.error('SMTP account creation failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ error: 'Impossible d’enregistrer le compte SMTP.' }, { status: 500 });
  }
}
