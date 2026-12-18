import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
export const dynamic = 'force-dynamic';
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(); if (!user) return unauthorized();
  const { id } = await params;
  const page = Math.max(1, Number(request.nextUrl.searchParams.get('page') ?? '1') || 1);
  const pageSize = Math.min(100, Math.max(10, Number(request.nextUrl.searchParams.get('pageSize') ?? '50') || 50));
  const campaign = await prisma.smsCampaign.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, phoneNumber: true, status: true, segments: true, provider: true, error: true, sentAt: true, deliveredAt: true, createdAt: true } } } });
  if (!campaign) return NextResponse.json({ error: 'Campagne SMS introuvable.' }, { status: 404 });
  const [counters, total] = await Promise.all([
    prisma.smsMessage.groupBy({ by: ['status'], where: { campaignId: id }, _count: { _all: true }, _sum: { segments: true } }),
    prisma.smsMessage.count({ where: { campaignId: id } }),
  ]);
  return NextResponse.json({ campaign: { ...campaign, messages: undefined }, messages: campaign.messages, counters, pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } });
}
