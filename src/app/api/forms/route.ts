import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { signupFormCreateSchema } from '@/lib/automations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const forms = await prisma.signupForm.findMany({ orderBy: { createdAt: 'desc' } });
    return NextResponse.json({ forms }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ forms: [], error: 'Migration de base de données en attente.' }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = signupFormCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Formulaire invalide.' }, { status: 422 });
  }
  const d = parsed.data;
  try {
    const form = await prisma.signupForm.create({
      data: {
        slug: d.slug,
        title: d.title,
        description: d.description,
        buttonLabel: d.buttonLabel,
        consentText: d.consentText,
        successMessage: d.successMessage,
        listId: d.listId || null,
        enabled: d.enabled,
      },
    });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'form.created', entity: 'SignupForm', entityId: form.id, metadata: { slug: form.slug } },
    });
    return NextResponse.json({ form }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Un formulaire utilise déjà cet identifiant d’URL.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Impossible de créer le formulaire.' }, { status: 500 });
  }
}
