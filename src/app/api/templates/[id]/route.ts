import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { emailTemplateSchema } from '@/lib/email/template-validation';

export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = emailTemplateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez les informations du modèle et ses blocs.' }, { status: 422 });
  try {
    const existing = await prisma.emailTemplate.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return NextResponse.json({ error: 'Modèle introuvable ou intégré en lecture seule.' }, { status: 404 });
    const template = await prisma.emailTemplate.update({
      where: { id },
      data: {
        ...parsed.data,
        blocks: parsed.data.blocks as unknown as Prisma.InputJsonValue,
      },
    });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'email-template.updated', entity: 'EmailTemplate', entityId: template.id },
    });
    return NextResponse.json({ template: { ...template, isBuiltin: false } });
  } catch (error) {
    console.error('Failed to update email template:', error);
    return NextResponse.json({ error: 'Impossible de modifier le modèle.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    const existing = await prisma.emailTemplate.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return NextResponse.json({ error: 'Modèle introuvable ou intégré en lecture seule.' }, { status: 404 });
    await prisma.emailTemplate.delete({ where: { id } });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'email-template.deleted', entity: 'EmailTemplate', entityId: id },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete email template:', error);
    return NextResponse.json({ error: 'Impossible de supprimer le modèle.' }, { status: 500 });
  }
}
