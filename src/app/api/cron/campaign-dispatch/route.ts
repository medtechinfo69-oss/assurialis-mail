import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasCronAuthorization } from '@/lib/cron-auth';
import { recoverCampaignJobs } from '@/lib/campaign-worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!hasCronAuthorization(request)) return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
  try {
    const result = await recoverCampaignJobs({ limit: 100 });
    const undispatched = await prisma.campaignJob.count({ where: { status: 'PENDING', dispatchedAt: null } });
    const ok = result.failures.length === 0 && undispatched === 0;
    return NextResponse.json({ ok, ...result, undispatched }, { status: ok ? 200 : 503 });
  } catch (error) {
    console.error('Campaign dispatch recovery failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Récupération de la file de campagnes impossible.' }, { status: 500 });
  }
}
