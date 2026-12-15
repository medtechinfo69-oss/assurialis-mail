import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  const [total, active, unsubscribed, bounced, complained, flagged, hotLeads, domainCount, verifiedDomainCount, campaignCount, latestImport] = await Promise.all([
    prisma.contact.count(),
    prisma.contact.count({ where: { status: 'ACTIVE' } }),
    prisma.contact.count({ where: { status: 'UNSUBSCRIBED' } }),
    prisma.contact.count({ where: { status: 'BOUNCED' } }),
    prisma.contact.count({ where: { status: 'COMPLAINED' } }),
    prisma.contact.count({ where: { isRoleAddress: true } }),
    prisma.contact.count({ where: { engagementScore: { gte: 70 }, status: 'ACTIVE' } }),
    prisma.sendingDomain.count(),
    prisma.sendingDomain.count({ where: { status: 'VERIFIED' } }),
    prisma.campaign.count(),
    prisma.importJob.findFirst({ where: { ownerId: user.id }, orderBy: { createdAt: 'desc' }, select: { id: true, originalName: true, status: true, totalRows: true, processedRows: true, createdAt: true } }),
  ]);
  return NextResponse.json({ total, active, unsubscribed, bounced, complained, flagged, hotLeads, domainCount, verifiedDomainCount, campaignCount, latestImport });
}
