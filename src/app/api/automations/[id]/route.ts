import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };
const patchSchema = z.object({
  enabled: z.boolean().optional(),
  name: z.string().trim().min(2).max(140).optional(),
  subject: z.string().trim().min(2).max(255).optional(),
  bodyText: z.string().trim().min(5).max(10000).optional(),
  delayHours: z.coerce.number().int().min(0).max(8760).optional(),
  threshold: z.coerce.number().int().min(0).max(100).optional(),
}).strict();

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Mise à jour invalide.' }, { status: 422 });
  const existing = await prisma.automationWorkflow.findUnique({ where: { id }, select: { id: true } });
  if (!existing) return NextResponse.json({ error: 'Automatisation introuvable.' }, { status: 404 });
  const workflow = await prisma.automationWorkflow.update({ where: { id }, data: parsed.data });
  await prisma.activityLog.create({
    data: { actor: user.email, action: parsed.data.enabled !== undefined ? (parsed.data.enabled ? 'automation.enabled' : 'automation.paused') : 'automation.updated', entity: 'AutomationWorkflow', entityId: id },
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
