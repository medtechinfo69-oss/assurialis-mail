import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { buildDomainView, getMailProvider, parseManualDkimRecords } from '@/lib/domain-service';
import { normalizeDkimRecords } from '@/lib/domains';

export const dynamic = 'force-dynamic';

const patchSchema = z.object({
  manualDkimRecords: z.array(z.object({ host: z.string(), type: z.enum(['TXT', 'CNAME']), value: z.string() })).max(10).optional(),
  bimiLogoUrl: z.string().trim().url().max(1024).nullable().optional(),
  bimiVmcUrl: z.string().trim().url().max(1024).nullable().optional(),
}).refine((value) => value.manualDkimRecords !== undefined || value.bimiLogoUrl !== undefined || value.bimiVmcUrl !== undefined, 'Aucun champ à mettre à jour.');

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Informations DKIM ou BIMI invalides.' }, { status: 422 });
  for (const value of [parsed.data.bimiLogoUrl, parsed.data.bimiVmcUrl]) {
    if (value && new URL(value).protocol !== 'https:') return NextResponse.json({ error: 'Les URL BIMI doivent utiliser HTTPS.' }, { status: 422 });
  }
  const existing = await prisma.sendingDomain.findUnique({ where: { id: id } });
  if (!existing) return NextResponse.json({ error: 'Domaine introuvable.' }, { status: 404 });
  try {
    const provider = getMailProvider();
    const records = parsed.data.manualDkimRecords === undefined
      ? parseManualDkimRecords(existing.manualDkimRecords)
      : provider === 'smtp' && parsed.data.manualDkimRecords.length
        ? normalizeDkimRecords(parsed.data.manualDkimRecords, existing.domain)
        : [];
    const data: Prisma.SendingDomainUpdateInput = {};
    if (parsed.data.manualDkimRecords !== undefined) {
      data.manualDkimRecords = records.length ? records as unknown as Prisma.InputJsonValue : Prisma.JsonNull;
      data.status = 'PENDING';
      data.lastDnsResults = Prisma.DbNull;
      data.lastCheckedAt = null;
    }
    if (parsed.data.bimiLogoUrl !== undefined) data.bimiLogoUrl = parsed.data.bimiLogoUrl;
    if (parsed.data.bimiVmcUrl !== undefined) data.bimiVmcUrl = parsed.data.bimiVmcUrl;
    const domain = await prisma.sendingDomain.update({ where: { id: existing.id }, data });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'sending-domain.updated', entity: 'SendingDomain', entityId: domain.id } });
    return NextResponse.json({ domain: buildDomainView(domain) });
  } catch (error) {
    if (error instanceof Error && /DKIM|hôte|enregistrement|domaine/i.test(error.message)) return NextResponse.json({ error: error.message }, { status: 422 });
    console.error('Failed to update sending domain:', error);
    return NextResponse.json({ error: 'Impossible de modifier le domaine.' }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const domain = await prisma.sendingDomain.findUnique({ where: { id: id }, include: { _count: { select: { senders: true } } } });
  if (!domain) return NextResponse.json({ error: 'Domaine introuvable.' }, { status: 404 });
  if (domain._count.senders) return NextResponse.json({ error: 'Supprimez d’abord les identités expéditeur de ce domaine.' }, { status: 409 });
  await prisma.sendingDomain.delete({ where: { id: domain.id } });
  await prisma.activityLog.create({ data: { actor: user.email, action: 'sending-domain.deleted', entity: 'SendingDomain', entityId: domain.id } });
  return NextResponse.json({ ok: true });
}
