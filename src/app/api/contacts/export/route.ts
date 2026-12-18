import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from '@e965/xlsx';
import { prisma } from '@/lib/prisma';
import { CONTACT_STATUSES, csvEscape } from '@/lib/contacts';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const params = request.nextUrl.searchParams;
  const q = (params.get('q') ?? '').trim();
  const status = params.get('status');
  const tag = params.get('tag');
  const listId = params.get('listId');
  const format = params.get('format') === 'xlsx' ? 'xlsx' : 'csv';
  const where: Prisma.ContactWhereInput = {};
  if (q) where.OR = [
    { email: { contains: q, mode: 'insensitive' } },
    { nom: { contains: q, mode: 'insensitive' } },
    { prenom: { contains: q, mode: 'insensitive' } },
  ];
  if (status && CONTACT_STATUSES.includes(status as (typeof CONTACT_STATUSES)[number])) where.status = status as (typeof CONTACT_STATUSES)[number];
  if (tag) where.tags = { some: { tag: { name: tag } } };
  if (listId) where.lists = { some: { listId } };
  const contacts = await prisma.contact.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100000, include: { tags: { include: { tag: true } } } });
  const matrix: unknown[][] = [
    ['email', 'prenom', 'nom', 'telephone_e164', 'statut', 'consentement_source', 'consentement_date', 'version_consentement_sms', 'score_engagement', 'adresse_de_role', 'tags'],
    ...contacts.map((contact) => [
      contact.email, contact.prenom, contact.nom, contact.phone ?? '', contact.status,
      contact.consentSource ?? '', contact.consentAt?.toISOString() ?? '', contact.consentTextVersion ?? '', contact.engagementScore,
      contact.isRoleAddress ? 'oui' : 'non', contact.tags.map(({ tag: item }) => item.name).join('|'),
    ]),
  ];
  const date = new Date().toISOString().slice(0, 10);
  if (format === 'xlsx') {
    const worksheet = XLSX.utils.aoa_to_sheet(matrix);
    worksheet['!cols'] = [{ wch: 32 }, { wch: 20 }, { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 24 }, { wch: 24 }, { wch: 24 }, { wch: 18 }, { wch: 18 }, { wch: 32 }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Contacts');
    const file = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const body = new Uint8Array(file.byteLength);
    body.set(file);
    return new NextResponse(body, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="assurialis-contacts-${date}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  }
  const csv = matrix.map((row) => row.map(csvEscape).join(',')).join('\r\n');
  return new NextResponse(`\uFEFF${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="assurialis-contacts-${date}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
