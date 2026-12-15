import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { campaignAudienceSchema, campaignAudienceWhere } from '@/lib/campaign-audience';

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = z.object({ audience: campaignAudienceSchema }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Audience invalide.' }, { status: 422 });
  try {
    const where = await campaignAudienceWhere(parsed.data.audience);
    const count = await prisma.contact.count({ where });
    return NextResponse.json({ eligibleCount: count });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Impossible de compter les destinataires.' }, { status: 422 });
  }
}
