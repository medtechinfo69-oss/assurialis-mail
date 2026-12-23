import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { AUTOMATION_PRESETS, automationCreateSchema } from '@/lib/automations';
import { findMatchingContactsForWorkflow, getActiveSmtpTransport } from '@/lib/automation-runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const [workflows, lists, smtp] = await Promise.all([
      prisma.automationWorkflow.findMany({ orderBy: [{ enabled: 'desc' }, { updatedAt: 'desc' }] }),
      prisma.contactList.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      getActiveSmtpTransport(),
    ]);

    const enriched = await Promise.all(
      workflows.map(async (wf) => {
        const match = await findMatchingContactsForWorkflow(wf, 1).catch(() => ({ total: 0, contacts: [] }));
        return {
          ...wf,
          matchingCount: match.total,
        };
      }),
    );

    return NextResponse.json(
      {
        workflows: enriched,
        lists,
        presets: AUTOMATION_PRESETS,
        smtp: {
          ready: Boolean(smtp),
          fromEmail: smtp?.fromEmail ?? null,
          label: smtp?.label ?? null,
        },
        checkedAt: new Date().toISOString(),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    console.error('Automations load failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json(
      { workflows: [], lists: [], presets: AUTOMATION_PRESETS, smtp: { ready: false, fromEmail: null, label: null }, error: 'Impossible de charger les automatisations.' },
      { status: 503 },
    );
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
      preheader: d.preheader,
      bodyText: d.bodyText,
      content: d.content?.length ? d.content : [{ id: 'legacy-body', type: 'paragraph', text: d.bodyText }],
      listId: d.listId || null,
    },
  });
  await prisma.activityLog.create({
    data: {
      actor: user.email,
      action: 'automation.created',
      entity: 'AutomationWorkflow',
      entityId: workflow.id,
      metadata: { name: workflow.name, trigger: workflow.trigger },
    },
  });
  return NextResponse.json({ workflow }, { status: 201 });
}
