import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete'), ids: z.array(z.string()).min(1).max(500) }),
  z.object({ action: z.literal('status'), ids: z.array(z.string()).min(1).max(500), status: z.enum(['ACTIVE', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED']) }),
  z.object({ action: z.literal('addTag'), ids: z.array(z.string()).min(1).max(500), tagName: z.string().trim().min(1).max(64) }),
  z.object({ action: z.literal('removeTag'), ids: z.array(z.string()).min(1).max(500), tagName: z.string().trim().min(1).max(64) }),
]);

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: 'Action ou sélection invalide.' }, { status: 422 });
  const { ids } = parsed.data;
  if (parsed.data.action === 'status' && parsed.data.status === 'ACTIVE') {
    const missingConsent = await prisma.contact.count({ where: { id: { in: ids }, OR: [{ consentSource: null }, { consentSource: '' }, { consentAt: null }] } });
    if (missingConsent) return NextResponse.json({ error: `${missingConsent} contact(s) n’ont pas de source ou de date de consentement. Complétez ces informations avant réactivation.` }, { status: 422 });
  }
  let affected = 0;
  await prisma.$transaction(async (tx) => {
    if (parsed.data.action === 'delete') {
      const result = await tx.contact.deleteMany({ where: { id: { in: ids } } });
      affected = result.count;
    } else if (parsed.data.action === 'status') {
      const result = await tx.contact.updateMany({ where: { id: { in: ids } }, data: { status: parsed.data.status } });
      affected = result.count;
    } else if (parsed.data.action === 'addTag') {
      const tag = await tx.tag.upsert({ where: { name: parsed.data.tagName }, update: {}, create: { name: parsed.data.tagName } });
      const result = await tx.contactTag.createMany({ data: ids.map((contactId) => ({ contactId, tagId: tag.id })), skipDuplicates: true });
      affected = result.count;
    } else {
      const tag = await tx.tag.findUnique({ where: { name: parsed.data.tagName } });
      if (tag) {
        const result = await tx.contactTag.deleteMany({ where: { contactId: { in: ids }, tagId: tag.id } });
        affected = result.count;
      }
    }
    await tx.activityLog.create({ data: { actor: user.email, action: `contacts.bulk.${parsed.data.action}`, entity: 'Contact', metadata: { selected: ids.length, affected } } });
  });
  return NextResponse.json({ ok: true, affected });
}
