import { NextRequest, NextResponse } from 'next/server';
import { compare, hash } from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const updateAccountSchema = z.object({
  currentPassword: z.string().max(200).optional().or(z.literal('')),
  name: z.string().trim().min(2, 'Nom d’utilisateur trop court (min. 2 caractères).').max(120).optional(),
  email: z.string().trim().toLowerCase().email('Adresse e-mail invalide.').max(320).optional(),
  newPassword: z.string().min(8, 'Le nouveau mot de passe doit contenir au moins 8 caractères.').max(200).optional().or(z.literal('')),
});

export async function GET() {
  const sessionUser = await requireUser();
  if (!sessionUser) return unauthorized();
  const user = await prisma.user.findUnique({
    where: { id: sessionUser.id },
    select: { id: true, email: true, name: true, updatedAt: true },
  });
  if (!user) return NextResponse.json({ error: 'Compte introuvable.' }, { status: 404 });
  return NextResponse.json({ user });
}

export async function PATCH(request: NextRequest) {
  const sessionUser = await requireUser();
  if (!sessionUser) return unauthorized();

  const parsed = updateAccountSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Champs invalides.' }, { status: 422 });
  }

  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
  if (!user || !user.isActive) return NextResponse.json({ error: 'Compte introuvable.' }, { status: 404 });

  const nextEmail = parsed.data.email ? parsed.data.email.trim().toLowerCase() : user.email;
  const emailChanged = nextEmail !== user.email;
  const passwordChanged = Boolean(parsed.data.newPassword && parsed.data.newPassword.length > 0);
  const nextName = parsed.data.name?.trim() || user.name || 'Administrateur Assurialis';

  if (emailChanged || passwordChanged) {
    if (!parsed.data.currentPassword) {
      return NextResponse.json(
        { error: 'Entrez votre mot de passe actuel pour modifier l’e-mail ou le mot de passe.' },
        { status: 422 },
      );
    }
    const passwordValid = await compare(parsed.data.currentPassword, user.passwordHash);
    if (!passwordValid) {
      return NextResponse.json({ error: 'Mot de passe actuel incorrect.' }, { status: 403 });
    }
  }

  if (emailChanged) {
    const taken = await prisma.user.findUnique({ where: { email: nextEmail }, select: { id: true } });
    if (taken && taken.id !== user.id) {
      return NextResponse.json({ error: 'Cette adresse e-mail est déjà utilisée.' }, { status: 409 });
    }
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      name: nextName,
      email: nextEmail,
      ...(passwordChanged ? { passwordHash: await hash(parsed.data.newPassword!, 12), totpSecret: null } : {}),
    },
    select: { id: true, email: true, name: true, updatedAt: true },
  });

  await prisma.activityLog.create({
    data: {
      actor: updated.email,
      action: passwordChanged && emailChanged
        ? 'admin.email_and_password_changed'
        : passwordChanged
          ? 'admin.password_changed'
          : emailChanged
            ? 'admin.email_changed'
            : 'admin.profile_updated',
      entity: 'User',
      entityId: updated.id,
    },
  });

  return NextResponse.json({
    ok: true,
    user: updated,
    mustRelogin: emailChanged || passwordChanged,
  });
}
