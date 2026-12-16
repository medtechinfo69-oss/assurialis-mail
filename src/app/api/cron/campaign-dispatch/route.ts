import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasCronAuthorization } from '@/lib/cron-auth';
import { hasQStashConfigured } from '@/lib/campaign-queue';
import { recoverCampaignJobs, runCampaignJobsInline } from '@/lib/campaign-worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!hasCronAuthorization(request)) return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
  try {
    const result = await recoverCampaignJobs({ limit: 100 });
    const inline = !hasQStashConfigured() ? await runCampaignJobsInline({ maxMs: 42_000 }) : null;
    const undispatched = hasQStashConfigured()
      ? await prisma.campaignJob.count({ where: { status: 'PENDING', dispatchedAt: null } })
      : 0;

    // Phase 7: evaluate enabled engagement-threshold automation metrics without adding a 4th Vercel schedule.
    let automationsEvaluated = 0;
    try {
      const enabledThreshold = await prisma.automationWorkflow.findMany({
        where: { enabled: true, trigger: 'ENGAGEMENT_THRESHOLD' },
        select: { id: true, threshold: true },
      });
      for (const wf of enabledThreshold) {
        const hotCount = await prisma.contact.count({ where: { status: 'ACTIVE', engagementScore: { gte: wf.threshold } } });
        if (hotCount > 0) {
          await prisma.automationWorkflow.update({ where: { id: wf.id }, data: { lastRunAt: new Date() } });
        }
        automationsEvaluated += 1;
      }
    } catch {
      // Non-blocking if Phase 7 migration is pending.
    }

    const ok = result.failures.length === 0 && undispatched === 0;
    return NextResponse.json({ ok, ...result, inline, undispatched, automationsEvaluated }, { status: ok ? 200 : 503 });
  } catch (error) {
    console.error('Campaign dispatch recovery failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Récupération de la file de campagnes impossible.' }, { status: 500 });
  }
}
