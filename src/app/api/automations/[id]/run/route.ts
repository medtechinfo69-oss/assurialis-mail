import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser, unauthorized } from '@/lib/api';
import { executeWorkflowNow } from '@/lib/automation-runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const runSchema = z.object({
  mode: z.enum(['test', 'send']),
  testEmail: z.string().trim().email('Adresse e-mail de test invalide.').optional(),
  maxRecipients: z.coerce.number().int().min(1).max(50).optional().default(25),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;

  const parsed = runSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Requête invalide.' }, { status: 422 });
  }

  try {
    const result = await executeWorkflowNow({
      workflowId: id,
      mode: parsed.data.mode,
      testEmail: parsed.data.testEmail,
      actorEmail: user.email,
      maxRecipients: parsed.data.maxRecipients,
    });
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Échec de l’exécution du scénario.';
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
