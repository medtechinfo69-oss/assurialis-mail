import { ContactStatus, Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { CONTACT_STATUSES, isRoleAddress, isValidEmail, normalizeEmail } from '@/lib/contacts';
import { errorResponse, requireUser, unauthorized } from '@/lib/api';

export const dynamic = 'force-dynamic';

const contactInput = z.object({
  email: z.string().trim().email().max(320),
  nom: z.string().trim().max(120).default(''),
  prenom: z.string().trim().max(120).default(''),
  status: z.enum(['ACTIVE', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED']).default('ACTIVE'),
  consentSource: z.string().trim().max(160).optional().nullable(),
  consentAt: z.string().datetime().optional().nullable(),
  consentTextVersion: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  tagNames: z.array(z.string().trim().min(1).max(64)).max(20).default([]),
  listIds: z.array(z.string().min(1)).max(20).default([]),
});

function makeWhere(searchParams: URLSearchParams): Prisma.ContactWhereInput {
  const q = (searchParams.get('q') ?? '').trim();
  const status = searchParams.get('status');
  const tag = searchParams.get('tag');
  const listId = searchParams.get('listId');
  const role = searchParams.get('role');
  const where: Prisma.ContactWhereInput = {};
  if (q) {
    where.OR = [
      { email: { contains: q, mode: 'insensitive' } },
      { nom: { contains: q, mode: 'insensitive' } },
      { prenom: { contains: q, mode: 'insensitive' } },
    ];
  }
  if (status && CONTACT_STATUSES.includes(status as ContactStatus)) where.status = status as ContactStatus;
  if (tag) where.tags = { some: { tag: { name: tag } } };
  if (listId) where.lists = { some: { listId } };
  if (role === 'true') where.isRoleAddress = true;
  if (role === 'false') where.isRoleAddress = false;
  return where;
}

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = request.nextUrl.searchParams;
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const pageSize = Math.min(100, Math.max(10, Number(params.get('pageSize') ?? '20') || 20));
  const includeMeta = params.get('includeMeta') === '1';
  const where = makeWhere(params);

  const listQuery = Promise.all([
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { email: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        email: true,
        nom: true,
        prenom: true,
        status: true,
        consentSource: true,
        consentAt: true,
        consentTextVersion: true,
        phone: true,
        engagementScore: true,
        isRoleAddress: true,
        mxStatus: true,
        createdAt: true,
        updatedAt: true,
        tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
        lists: { select: { list: { select: { id: true, name: true } } } },
      },
    }),
  ]);

  if (!includeMeta) {
    const [total, contacts] = await listQuery;
    return NextResponse.json({
      contacts: contacts.map((contact) => ({
        ...contact,
        tags: contact.tags.map(({ tag }) => tag),
        lists: contact.lists.map(({ list }) => list),
      })),
      pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) },
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  const [[total, contacts], statusRows, flagged, lists, segments, tags] = await Promise.all([
    listQuery,
    prisma.contact.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.contact.count({ where: { isRoleAddress: true } }),
    prisma.contactList.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, description: true, _count: { select: { members: true } } },
    }),
    prisma.savedSegment.findMany({
      orderBy: { updatedAt: 'desc' },
      select: { id: true, name: true, filters: true },
    }),
    prisma.tag.findMany({
      orderBy: { name: 'asc' },
      select: { name: true },
    }),
  ]);

  const counts: Record<string, number> = {};
  let allTotal = 0;
  for (const row of statusRows) {
    counts[row.status] = row._count._all;
    allTotal += row._count._all;
  }

  return NextResponse.json({
    contacts: contacts.map((contact) => ({
      ...contact,
      tags: contact.tags.map(({ tag }) => tag),
      lists: contact.lists.map(({ list }) => list),
    })),
    pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) },
    meta: {
      stats: {
        total: allTotal,
        active: counts.ACTIVE ?? 0,
        unsubscribed: counts.UNSUBSCRIBED ?? 0,
        bounced: counts.BOUNCED ?? 0,
        complained: counts.COMPLAINED ?? 0,
        flagged,
      },
      lists: lists.map(({ _count, ...list }) => ({ ...list, contactCount: _count.members })),
      segments,
      allTags: tags.map((t) => t.name),
    },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const body = contactInput.parse(await request.json());
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) return NextResponse.json({ error: 'Format d’adresse e-mail invalide.' }, { status: 422 });
    const phone = body.phone?.trim() || null;
    if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) return NextResponse.json({ error: 'Le téléphone doit être au format international E.164, par exemple +21612345678.' }, { status: 422 });
    if (body.status === 'ACTIVE' && (!body.consentSource?.trim() || !body.consentAt)) {
      return NextResponse.json({ error: 'Pour un contact actif, indiquez la source et la date du consentement.' }, { status: 422 });
    }
    const contact = await prisma.$transaction(async (tx) => {
      const tags = await Promise.all(
        Array.from(new Set(body.tagNames.map((tag) => tag.trim()).filter(Boolean))).map((name) =>
          tx.tag.upsert({ where: { name }, update: {}, create: { name } }),
        ),
      );
      return tx.contact.create({
        data: {
          email,
          nom: body.nom,
          prenom: body.prenom,
          status: body.status,
          consentSource: body.consentSource?.trim() || null,
          consentAt: body.consentAt ? new Date(body.consentAt) : null,
          consentTextVersion: body.consentTextVersion?.trim() || null,
          phone,
          isRoleAddress: isRoleAddress(email),
          mxStatus: 'NOT_CHECKED',
          tags: { create: tags.map((tag) => ({ tag: { connect: { id: tag.id } } })) },
          lists: { create: Array.from(new Set(body.listIds.map((l) => l.trim()).filter(Boolean))).map((listId) => ({ list: { connect: { id: listId } } })) },
        },
        include: { tags: { include: { tag: true } }, lists: { include: { list: true } } },
      });
    });
    await prisma.activityLog.create({ data: { actor: user.email, action: 'contact.created', entity: 'Contact', entityId: contact.id } });
    return NextResponse.json({
      contact: {
        ...contact,
        tags: contact.tags.map(({ tag }) => tag),
        lists: contact.lists.map(({ list }) => list),
      },
    }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: 'Cette adresse e-mail existe déjà dans vos contacts.' }, { status: 409 });
    }
    if (error instanceof z.ZodError) return NextResponse.json({ error: 'Vérifiez les champs du formulaire.', details: error.flatten() }, { status: 422 });
    return errorResponse(error);
  }
}
