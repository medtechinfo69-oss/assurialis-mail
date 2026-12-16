import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { decryptSecret, encryptSecret } from '@/lib/security';
import {
  formatSmtpError,
  smtpAccountUpdateSchema,
  toSafeSmtpAccount,
  verifySmtpCredentials,
} from '@/lib/email/smtp-accounts';
import { resolveVpnProxyForAccount } from '@/lib/network/vpn-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = smtpAccountUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? 'Champs SMTP invalides.';
    return NextResponse.json({ error: first }, { status: 422 });
  }
  const existing = await prisma.smtpAccount.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: 'Compte SMTP introuvable.' }, { status: 404 });

  const data = parsed.data;
  const newPassword = data.password && data.password.trim().length >= 4 ? data.password : null;
  const credentialsChanged = Boolean(
    newPassword ||
    (data.host !== undefined && data.host !== existing.host) ||
    (data.port !== undefined && data.port !== existing.port) ||
    (data.username !== undefined && data.username !== existing.username) ||
    (data.fromEmail !== undefined && data.fromEmail !== existing.fromEmail),
  );

  const updateData: Prisma.SmtpAccountUpdateInput = {};
  if (data.label !== undefined) updateData.label = data.label;
  if (data.providerPreset !== undefined) updateData.providerPreset = data.providerPreset;
  if (data.host !== undefined) updateData.host = data.host;
  if (data.port !== undefined) updateData.port = data.port;
  if (data.username !== undefined) updateData.username = data.username;
  if (newPassword) {
    updateData.encryptedPassword = encryptSecret(newPassword);
  }
  if (data.fromEmail !== undefined) updateData.fromEmail = data.fromEmail;
  if (data.fromName !== undefined) updateData.fromName = data.fromName;
  if (data.replyTo !== undefined) updateData.replyTo = data.replyTo || null;
  if (data.dailyLimit !== undefined) updateData.dailyLimit = data.dailyLimit;
  if (data.isDefault !== undefined) updateData.isDefault = data.isDefault;
  if (data.vpnMode !== undefined) (updateData as Record<string, unknown>).vpnMode = data.vpnMode;

  const wantsActive = Boolean(data.verifyAndActivate || data.isEnabled === true);
  let verified = false;
  let latencyMs: number | null = null;

  if (data.isEnabled === false && !data.verifyAndActivate) {
    updateData.isEnabled = false;
  } else if (wantsActive) {
    const targetHost = data.host ?? existing.host;
    const targetPort = data.port ?? existing.port;
    const targetUser = data.username ?? existing.username;
    const targetFromEmail = data.fromEmail ?? existing.fromEmail;
    const targetPreset = data.providerPreset ?? existing.providerPreset;
    const targetVpnMode = data.vpnMode ?? ((existing as { vpnMode?: string }).vpnMode ?? 'auto');
    let targetPassword: string;
    try {
      targetPassword = newPassword ?? decryptSecret(existing.encryptedPassword);
    } catch {
      return NextResponse.json(
        { error: 'Impossible de déchiffrer le mot de passe stocké. Saisissez-le à nouveau.', verified: false },
        { status: 500 },
      );
    }
    const now = new Date();
    try {
      const { proxy } = await resolveVpnProxyForAccount({
        fromEmail: targetFromEmail,
        host: targetHost,
        providerPreset: targetPreset,
        vpnMode: targetVpnMode,
      });
      const check = await verifySmtpCredentials({
        host: targetHost,
        port: targetPort,
        username: targetUser,
        password: targetPassword,
        proxy,
        timeoutMs: 10_000,
      });
      verified = true;
      latencyMs = check.latencyMs;
      updateData.isEnabled = true;
      updateData.lastTestedAt = now;
      updateData.lastTestError = null;
    } catch (error) {
      const message = formatSmtpError(error);
      const savedFailed = await prisma.smtpAccount.update({
        where: { id },
        data: {
          ...updateData,
          isEnabled: false,
          lastTestedAt: now,
          lastTestError: message.slice(0, 390),
        },
      });
      return NextResponse.json(
        { error: message, account: toSafeSmtpAccount(savedFailed), verified: false },
        { status: 502 },
      );
    }
  } else if (credentialsChanged) {
    updateData.isEnabled = false;
    updateData.lastTestedAt = null;
    updateData.lastTestError = null;
  }

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.smtpAccount.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } });
      }
      return tx.smtpAccount.update({ where: { id }, data: updateData });
    });
    await prisma.activityLog.create({
      data: {
        actor: user.email,
        action: verified ? 'smtp-account.verified_active' : 'smtp-account.updated',
        entity: 'SmtpAccount',
        entityId: id,
      },
    });
    return NextResponse.json({ account: toSafeSmtpAccount(updated), verified, latencyMs });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Cette adresse expéditeur est déjà utilisée par un autre compte.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Impossible de mettre à jour ce compte SMTP.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const existing = await prisma.smtpAccount.findUnique({ where: { id }, select: { id: true, fromEmail: true } });
  if (!existing) return NextResponse.json({ error: 'Compte SMTP introuvable.' }, { status: 404 });
  await prisma.smtpAccount.delete({ where: { id } });
  await prisma.activityLog.create({
    data: { actor: user.email, action: 'smtp-account.deleted', entity: 'SmtpAccount', entityId: id, metadata: { fromEmail: existing.fromEmail } },
  });
  return NextResponse.json({ ok: true });
}
