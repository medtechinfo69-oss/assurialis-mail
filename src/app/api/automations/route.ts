import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { AUTOMATION_PRESETS, automationCreateSchema } from '@/lib/automations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const [workflows, lists] = await Promise.all([
      prisma.automationWorkflow.findMany({ orderBy: [{ enabled: 'desc' }, { updatedAt: 'desc' }] }),
      prisma.contactList.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    ]);
    return NextResponse.json({ workflows, lists, presets: AUTOMATION_PRESETS });
  } catch (error) {
    console.error('Automations load failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ workflows: [], lists: [], presets: AUTOMATION_PRESETS, error: 'Migration Phase 7 en attente.' }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = automationCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Paramètres d’automatisation invalides.' }, { status: 422 });
  }
  const d = parsed.data;
  const workflow = await prisma.automationWorkflow.create({
    data: {
      name: d.name,
      description: d.description,
      trigger: d.trigger,
      enabled: d.enabled,
      delayHours: d.delayHours,
      threshold: d.threshold,
      subject: d.subject,
      bodyText: d.bodyText,
      listId: d.listId || null,
    },
  });
  await prisma.activityLog.create({
    data: { actor: user.email, action: 'automation.created', entity: 'AutomationWorkflow', entityId: workflow.id },
  });
  return NextResponse.json({ workflow }, { status: 201 });
}
