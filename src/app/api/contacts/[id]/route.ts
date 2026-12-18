import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { isRoleAddress, isValidEmail, normalizeEmail } from '@/lib/contacts';
import { errorResponse, requireUser, unauthorized } from '@/lib/api';

const updateSchema = z.object({
  email: z.string().trim().email().max(320).optional(),
  nom: z.string().trim().max(120).optional(),
  prenom: z.string().trim().max(120).optional(),
  status: z.enum(['ACTIVE', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED']).optional(),
  consentSource: z.string().trim().max(160).optional().nullable(),
  consentAt: z.string().datetime().optional().nullable(),
  consentTextVersion: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  tagNames: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  listIds: z.array(z.string().min(1)).max(20).optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    const body = updateSchema.parse(await request.json());
    const previous = await prisma.contact.findUnique({ where: { id: id }, select: { status: true, consentSource: true, consentAt: true } });
    if (!previous) return NextResponse.json({ error: 'Contact introuvable.' }, { status: 404 });
    const nextStatus = body.status ?? previous.status;
    const nextConsentSource = body.consentSource !== undefined ? body.consentSource?.trim() || null : previous.consentSource;
    const nextConsentAt = body.consentAt !== undefined ? (body.consentAt ? new Date(body.consentAt) : null) : previous.consentAt;
    const isConsentUpdate = body.status === 'ACTIVE' || body.consentSource !== undefined || body.consentAt !== undefined;
    if (nextStatus === 'ACTIVE' && isConsentUpdate && (!nextConsentSource || !nextConsentAt)) {
      return NextResponse.json({ error: 'Pour activer un contact, indiquez la source et la date du consentement.' }, { status: 422 });
    }
    const data: Prisma.ContactUpdateInput = {};
    if (body.email !== undefined) {
      const email = normalizeEmail(body.email);
      if (!isValidEmail(email)) return NextResponse.json({ error: 'Format d’adresse e-mail invalide.' }, { status: 422 });
      data.email = email;
      data.isRoleAddress = isRoleAddress(email);
    }
    if (body.phone !== undefined) {
      const phone = body.phone?.trim() || null;
      if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) return NextResponse.json({ error: 'Le téléphone doit être au format international E.164, par exemple +21612345678.' }, { status: 422 });
      data.phone = phone;
    }
    if (body.consentTextVersion !== undefined) data.consentTextVersion = body.consentTextVersion?.trim() || null;
    if (body.nom !== undefined) data.nom = body.nom;
    if (body.prenom !== undefined) data.prenom = body.prenom;
    if (body.status !== undefined) data.status = body.status;
    if (body.consentSource !== undefined) data.consentSource = body.consentSource?.trim() || null;
    if (body.consentAt !== undefined) data.consentAt = body.consentAt ? new Date(body.consentAt) : null;

    const contact = await prisma.$transaction(async (tx) => {
      if (body.tagNames !== undefined) {
        const tagNames = Array.from(new Set(body.tagNames.map((tag) => tag.trim()).filter(Boolean)));
        const tags = await Promise.all(tagNames.map((name) => tx.tag.upsert({ where: { name }, update: {}, create: { name } })));
        await tx.contactTag.deleteMany({ where: { contactId: id } });
        data.tags = { create: tags.map((tag) => ({ tag: { connect: { id: tag.id } } })) };
      }
      if (body.listIds !== undefined) {
        const uniqueListIds = Array.from(new Set(body.listIds.map((l) => l.trim()).filter(Boolean)));
        await tx.contactListMember.deleteMany({ where: { contactId: id } });
        if (uniqueListIds.length) {
          data.lists = { create: uniqueListIds.map((listId) => ({ list: { connect: { id: listId } } })) };
        }
      }
      return tx.contact.update({
        where: { id: id }, data,
        include: { tags: { include: { tag: true } }, lists: { include: { list: true } } },
      });
    });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'contact.updated', entity: 'Contact', entityId: contact.id } });
    return NextResponse.json({ contact: { ...contact, tags: contact.tags.map(({ tag }) => tag), lists: contact.lists.map(({ list }) => list) } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return NextResponse.json({ error: 'Cette adresse e-mail est déjà utilisée.' }, { status: 409 });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') return NextResponse.json({ error: 'Contact introuvable.' }, { status: 404 });
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Vérifiez les champs du formulaire.' }, { status: 422 });
    return errorResponse(error);
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const contact = await prisma.contact.findUnique({ where: { id: id }, select: { id: true, email: true } });
  if (!contact) return NextResponse.json({ error: 'Contact introuvable.' }, { status: 404 });
  await prisma.$transaction([
    prisma.contact.delete({ where: { id: id } }),
    prisma.activityLog.create({ data: { actor: user.email, action: 'contact.deleted', entity: 'Contact', entityId: id, metadata: { email: contact.email } } }),
  ]);
  return NextResponse.json({ ok: true });
}
