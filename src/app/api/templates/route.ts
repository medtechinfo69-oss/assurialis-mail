import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { BUILT_IN_TEMPLATES, type EmailTemplateBlock } from '@/lib/email/templates';
import { emailTemplateSchema } from '@/lib/email/template-validation';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const saved = await prisma.emailTemplate.findMany({
      orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, category: true, description: true, subject: true, preheader: true, blocks: true, createdAt: true, updatedAt: true },
    });
    const templates = [
      ...BUILT_IN_TEMPLATES,
      ...saved.map((template) => ({
        ...template,
        blocks: template.blocks as unknown as EmailTemplateBlock[],
        isBuiltin: false,
      })),
    ];
    return NextResponse.json({ templates }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Failed to load email templates:', error);
    return NextResponse.json({
      templates: BUILT_IN_TEMPLATES,
      storageAvailable: false,
      storageMessage: 'Les modèles intégrés sont consultables. La sauvegarde nécessite la base de données configurée et la migration Phase 3 appliquée.',
    });
  }
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = emailTemplateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Vérifiez les informations du modèle et ses blocs.' }, { status: 422 });
  try {
    const template = await prisma.emailTemplate.create({
      data: {
        ...parsed.data,
        blocks: parsed.data.blocks as unknown as Prisma.InputJsonValue,
      },
    });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'email-template.created', entity: 'EmailTemplate', entityId: template.id },
    });
    return NextResponse.json({ template: { ...template, isBuiltin: false } }, { status: 201 });
  } catch (error) {
    console.error('Failed to create email template:', error);
    return NextResponse.json({ error: 'Impossible d’enregistrer le modèle.' }, { status: 500 });
  }
}
