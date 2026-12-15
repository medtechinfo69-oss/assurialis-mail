import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { csvEscape } from '@/lib/contacts';
import { requireUser, unauthorized } from '@/lib/api';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const job = await prisma.importJob.findFirst({ where: { id: id, ownerId: user.id }, select: { id: true, originalName: true } });
  if (!job) return NextResponse.json({ error: 'Import introuvable.' }, { status: 404 });
  const issues = await prisma.importIssue.findMany({ where: { jobId: job.id }, orderBy: { rowNumber: 'asc' }, take: 100000 });
  const csv = [
    ['ligne', 'email', 'categorie', 'detail'],
    ...issues.map((issue) => [issue.rowNumber, issue.email ?? '', issue.category, issue.reason]),
  ].map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const base = job.originalName.replace(/\.(csv|xlsx)$/i, '').replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80);
  return new NextResponse(`\uFEFF${csv}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="rapport-import-${base}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
