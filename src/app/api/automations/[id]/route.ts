import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { automationUpdateSchema } from '@/lib/automations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = automationUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Mise à jour invalide.' }, { status: 422 });
  }
  const existing = await prisma.automationWorkflow.findUnique({ where: { id }, select: { id: true, name: true } });
  if (!existing) return NextResponse.json({ error: 'Automatisation introuvable.' }, { status: 404 });

  const data = {
    ...parsed.data,
    ...(parsed.data.listId !== undefined ? { listId: parsed.data.listId || null } : {}),
  };
  const workflow = await prisma.automationWorkflow.update({ where: { id }, data });
  await prisma.activityLog.create({
    data: {
      actor: user.email,
      action:
        Object.keys(parsed.data).length === 1 && parsed.data.enabled !== undefined
          ? parsed.data.enabled
            ? 'automation.enabled'
            : 'automation.paused'
          : 'automation.updated',
      entity: 'AutomationWorkflow',
      entityId: id,
      metadata: { name: workflow.name },
    },
  });
  return NextResponse.json({ workflow });
}

export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  await prisma.automationWorkflow.delete({ where: { id } }).catch(() => null);
  await prisma.activityLog.create({
    data: { actor: user.email, action: 'automation.deleted', entity: 'AutomationWorkflow', entityId: id },
  });
  return NextResponse.json({ ok: true });
}
