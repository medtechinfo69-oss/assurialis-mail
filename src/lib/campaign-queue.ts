import { Client } from '@upstash/qstash';
import { prisma } from '@/lib/prisma';
import { getPublicAppOrigin } from '@/lib/campaign-security';

export function hasQStashConfigured() {
  return Boolean(
    process.env.QSTASH_TOKEN?.trim() &&
    process.env.QSTASH_CURRENT_SIGNING_KEY?.trim() &&
    process.env.QSTASH_NEXT_SIGNING_KEY?.trim(),
  );
}

export function campaignQueueConfigured() {
  // Always true: uses signed QStash when configured, or direct in-process batch sending otherwise (zero external queue needed).
  return true;
}

export async function dispatchCampaignJob(jobId: string) {
  const job = await prisma.campaignJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== 'PENDING' || job.dispatchedAt) return { dispatched: false, messageId: job?.qstashMessageId ?? null };
  const origin = getPublicAppOrigin();
  const url = `${origin}/api/jobs/campaign`;
  const now = new Date();

  if (!hasQStashConfigured()) {
    // Direct mode: caller (launch route or campaign-dispatch cron) executes pending jobs directly.
    return { dispatched: false, messageId: null, directMode: true as const };
  }

  const token = process.env.QSTASH_TOKEN!.trim();
  const client = new Client({ token });
  const published = await client.publishJSON({
    url,
    body: { jobId: job.id },
    retries: 5,
    ...(job.runAt.getTime() > now.getTime() + 1_000 ? { notBefore: Math.ceil(job.runAt.getTime() / 1000) } : {}),
    deduplicationId: `campaign-job-${job.id}-dispatch-${job.dispatchAttempt}`,
    flowControl: { key: `campaign_${job.campaignId}`, parallelism: 1 },
  });
  await prisma.campaignJob.updateMany({
    where: { id: job.id, status: 'PENDING', dispatchAttempt: job.dispatchAttempt, dispatchedAt: null },
    data: { dispatchedAt: new Date(), qstashMessageId: published.messageId, dispatchAttempt: { increment: 1 } },
  });
  return { dispatched: true, messageId: published.messageId };
}

export async function dispatchPendingCampaignJobs({ campaignId, limit = 100 }: { campaignId?: string; limit?: number } = {}) {
  if (!hasQStashConfigured()) {
    return { scanned: 0, dispatched: 0, failures: [] as string[], directMode: true as const };
  }
  const jobs = await prisma.campaignJob.findMany({
    where: { status: 'PENDING', dispatchedAt: null, ...(campaignId ? { campaignId } : {}) },
    select: { id: true },
    take: Math.max(1, Math.min(500, limit)),
    orderBy: [{ runAt: 'asc' }, { createdAt: 'asc' }],
  });
  let dispatched = 0;
  const failures: string[] = [];
  for (const job of jobs) {
    try {
      const result = await dispatchCampaignJob(job.id);
      if (result.dispatched) dispatched += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Publication QStash impossible.';
      failures.push(job.id);
      console.error(`Campaign job dispatch failed for ${job.id}:`, message);
    }
  }
  return { scanned: jobs.length, dispatched, failures };
}
