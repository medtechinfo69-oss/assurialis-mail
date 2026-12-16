import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { findMatchingContactsForWorkflow } from '@/lib/automation-runner';
import { AUTOMATION_TRIGGER_INFO, type AutomationTrigger } from '@/lib/automations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;

  const workflow = await prisma.automationWorkflow.findUnique({ where: { id } });
  if (!workflow) return NextResponse.json({ error: 'Automatisation introuvable.' }, { status: 404 });

  const { total, contacts } = await findMatchingContactsForWorkflow(workflow, 30);
  const info = AUTOMATION_TRIGGER_INFO[workflow.trigger as AutomationTrigger];

  return NextResponse.json(
    {
      workflowId: workflow.id,
      name: workflow.name,
      trigger: workflow.trigger,
      ruleSummary: info?.when ?? '',
      isInternalAlert: Boolean(info?.isInternalAlert),
      total,
      contacts: contacts.map((c) => ({
        id: c.id,
        email: c.email,
        prenom: c.prenom,
        nom: c.nom,
        engagementScore: c.engagementScore,
        consentSource: c.consentSource,
        createdAt: c.createdAt.toISOString(),
      })),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
