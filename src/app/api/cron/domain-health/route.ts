import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasCronAuthorization } from '@/lib/cron-auth';
import { refreshSendingDomain } from '@/lib/domain-service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!hasCronAuthorization(request)) return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
  const domains = await prisma.sendingDomain.findMany({ orderBy: { lastCheckedAt: 'asc' }, take: 40 });
  let checked = 0;
  let ready = 0;
  const failed: string[] = [];
  for (let index = 0; index < domains.length; index += 5) {
    const group = domains.slice(index, index + 5);
    const results = await Promise.allSettled(group.map((domain) => refreshSendingDomain(domain)));
    results.forEach((result, offset) => {
      if (result.status === 'fulfilled') {
        checked += 1;
        if (result.value.ready) ready += 1;
      } else {
        failed.push(group[offset]!.id);
        console.error(`Scheduled domain health check failed for ${group[offset]!.domain}:`, result.reason);
      }
    });
  }
  const expired = await prisma.senderIdentity.updateMany({
    where: { status: 'PENDING_EMAIL', verificationExpiresAt: { lte: new Date() } },
    data: { verificationTokenHash: null, verificationExpiresAt: null },
  });
  return NextResponse.json({ ok: failed.length === 0, checked, ready, failed, expiredVerificationTokens: expired.count });
}
