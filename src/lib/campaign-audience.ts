import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';

export const campaignAudienceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }).strict(),
  z.object({ type: z.literal('list'), listId: z.string().trim().min(1).max(128) }).strict(),
  z.object({ type: z.literal('segment'), segmentId: z.string().trim().min(1).max(128) }).strict(),
]);

export type CampaignAudience = z.infer<typeof campaignAudienceSchema>;

export const savedSegmentFiltersSchema = z.object({
  q: z.string().max(120).optional().default(''),
  status: z.enum(['ALL', 'ACTIVE', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED']).optional().default('ALL'),
  tag: z.string().max(64).optional().default(''),
  listId: z.string().max(128).optional().default(''),
}).strict();

export const campaignAudienceSnapshotSchema = z.union([
  campaignAudienceSchema,
  z.object({
    type: z.literal('segment'),
    segmentId: z.string().trim().min(1).max(128),
    filtersSnapshot: savedSegmentFiltersSchema,
  }).strict(),
]);

export type CampaignAudienceSnapshot = z.infer<typeof campaignAudienceSnapshotSchema>;

export function recipientEligibilityWhere(): Prisma.ContactWhereInput {
  return {
    status: 'ACTIVE',
    consentSource: { not: '' },
    consentAt: { not: null },
    consentRecords: { some: { noticeAcknowledged: true, partnerOptIn: true } },
    suppressionEntries: { none: { channel: 'EMAIL' } },
    isRoleAddress: false,
    mxStatus: { not: 'INVALID' },
  };
}

export function whereFromSavedFilters(filters: z.infer<typeof savedSegmentFiltersSchema>): Prisma.ContactWhereInput {
  const where: Prisma.ContactWhereInput = {};
  if (filters.q.trim()) {
    const q = filters.q.trim();
    where.OR = [
      { email: { contains: q, mode: 'insensitive' } },
      { nom: { contains: q, mode: 'insensitive' } },
      { prenom: { contains: q, mode: 'insensitive' } },
    ];
  }
  if (filters.status !== 'ALL') where.status = filters.status;
  if (filters.tag) where.tags = { some: { tag: { name: filters.tag } } };
  if (filters.listId) where.lists = { some: { listId: filters.listId } };
  return where;
}

export async function campaignAudienceSourceWhere(audience: CampaignAudienceSnapshot): Promise<Prisma.ContactWhereInput> {
  if (audience.type === 'all') return {};
  if (audience.type === 'list') {
    const list = await prisma.contactList.findUnique({ where: { id: audience.listId }, select: { id: true } });
    if (!list) throw new Error('La liste sélectionnée est introuvable.');
    return { lists: { some: { listId: list.id } } };
  }
  if ('filtersSnapshot' in audience) {
    const parsed = savedSegmentFiltersSchema.safeParse(audience.filtersSnapshot);
    if (!parsed.success) throw new Error('Filtres de segment invalides.');
    return whereFromSavedFilters(parsed.data);
  }
  const segment = await prisma.savedSegment.findUnique({ where: { id: audience.segmentId }, select: { filters: true } });
  const parsed = savedSegmentFiltersSchema.safeParse(segment?.filters);
  if (!parsed.success) throw new Error('Filtres de segment invalides.');
  return whereFromSavedFilters(parsed.data);
}

/** Resolves only a server-owned list/segment reference; client filters are never turned into Prisma input directly. */
export async function campaignAudienceWhere(
  audience: CampaignAudienceSnapshot,
  db: Pick<typeof prisma, 'contactList' | 'savedSegment'> = prisma,
): Promise<Prisma.ContactWhereInput> {
  const eligibility = recipientEligibilityWhere();
  if (audience.type === 'all') return eligibility;
  if (audience.type === 'list') {
    const list = await db.contactList.findUnique({ where: { id: audience.listId }, select: { id: true } });
    if (!list) throw new Error('La liste sélectionnée est introuvable.');
    return { AND: [eligibility, { lists: { some: { listId: list.id } } }] };
  }
  if ('filtersSnapshot' in audience) {
    const parsed = savedSegmentFiltersSchema.safeParse(audience.filtersSnapshot);
    if (!parsed.success) throw new Error('L’instantané de filtres de ce segment est invalide.');
    return { AND: [eligibility, whereFromSavedFilters(parsed.data)] };
  }
  const segment = await db.savedSegment.findUnique({ where: { id: audience.segmentId }, select: { filters: true } });
  if (!segment) throw new Error('Le segment sélectionné est introuvable.');
  const parsed = savedSegmentFiltersSchema.safeParse(segment.filters);
  if (!parsed.success) throw new Error('Les filtres de ce segment ne sont pas valides. Vérifiez-le dans Contacts.');
  return { AND: [eligibility, whereFromSavedFilters(parsed.data)] };
}

export async function snapshotCampaignAudience(audience: CampaignAudience): Promise<CampaignAudienceSnapshot> {
  if (audience.type === 'segment') {
    const segment = await prisma.savedSegment.findUnique({ where: { id: audience.segmentId }, select: { filters: true } });
    if (!segment) throw new Error('Le segment sélectionné est introuvable.');
    const parsed = savedSegmentFiltersSchema.safeParse(segment.filters);
    if (!parsed.success) throw new Error('Les filtres de ce segment ne sont pas valides. Vérifiez-le dans Contacts.');
    return { ...audience, filtersSnapshot: parsed.data };
  }
  if (audience.type === 'list') await campaignAudienceWhere(audience);
  return audience;
}

export async function countCampaignAudience(audience: CampaignAudienceSnapshot) {
  const where = await campaignAudienceWhere(audience);
  return prisma.contact.count({ where });
}
