import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { signupFormUpdateSchema } from '@/lib/automations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;

  const parsed = signupFormUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Mise à jour invalide.' }, { status: 422 });
  }

  const existing = await prisma.signupForm.findUnique({ where: { id }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: 'Formulaire introuvable.' }, { status: 404 });

  try {
    const data = {
      ...parsed.data,
      ...(parsed.data.listId !== undefined ? { listId: parsed.data.listId || null } : {}),
    };
    const form = await prisma.signupForm.update({ where: { id }, data });
    await prisma.activityLog.create({
      data: {
        actor: user.email,
        action:
          Object.keys(parsed.data).length === 1 && parsed.data.enabled !== undefined
            ? parsed.data.enabled
              ? 'form.enabled'
              : 'form.paused'
            : 'form.updated',
        entity: 'SignupForm',
        entityId: id,
        metadata: { slug: form.slug, title: form.title },
      },
    });
    return NextResponse.json({ form });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Cet identifiant d’URL est déjà utilisé par un autre formulaire.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Impossible de modifier le formulaire.' }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  await prisma.signupForm.delete({ where: { id } }).catch(() => null);
  await prisma.activityLog.create({ data: { actor: user.email, action: 'form.deleted', entity: 'SignupForm', entityId: id } });
  return NextResponse.json({ ok: true });
}
