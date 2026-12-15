import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { encryptSecret } from '@/lib/security';
import { smtpAccountUpdateSchema, toSafeSmtpAccount } from '@/lib/email/smtp-accounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
  const updateData: Prisma.SmtpAccountUpdateInput = {};
  if (data.label !== undefined) updateData.label = data.label;
  if (data.providerPreset !== undefined) updateData.providerPreset = data.providerPreset;
  if (data.host !== undefined) updateData.host = data.host;
  if (data.port !== undefined) updateData.port = data.port;
  if (data.username !== undefined) updateData.username = data.username;
  if (data.password && data.password.trim().length >= 4) {
    updateData.encryptedPassword = encryptSecret(data.password);
  }
  if (data.fromEmail !== undefined) updateData.fromEmail = data.fromEmail;
  if (data.fromName !== undefined) updateData.fromName = data.fromName;
  if (data.replyTo !== undefined) updateData.replyTo = data.replyTo || null;
  if (data.dailyLimit !== undefined) updateData.dailyLimit = data.dailyLimit;
  if (data.isDefault !== undefined) updateData.isDefault = data.isDefault;
  if (data.isEnabled !== undefined) updateData.isEnabled = data.isEnabled;

  try {
    const updated = await prisma.$transaction(async (tx) => {
      if (data.isDefault) {
        await tx.smtpAccount.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } });
      }
      return tx.smtpAccount.update({ where: { id }, data: updateData });
    });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'smtp-account.updated', entity: 'SmtpAccount', entityId: id },
    });
    return NextResponse.json({ account: toSafeSmtpAccount(updated) });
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
