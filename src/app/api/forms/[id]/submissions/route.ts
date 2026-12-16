import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;

  const form = await prisma.signupForm.findUnique({
    where: { id },
    select: { id: true, title: true, slug: true, submissionsCount: true },
  });
  if (!form) return NextResponse.json({ error: 'Formulaire introuvable.' }, { status: 404 });

  const submissions = await prisma.signupSubmission.findMany({
    where: { formId: id },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, email: true, prenom: true, nom: true, contactId: true, createdAt: true },
  });

  return NextResponse.json(
    {
      form,
      submissions: submissions.map((s) => ({
        ...s,
        createdAt: s.createdAt.toISOString(),
      })),
    },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
