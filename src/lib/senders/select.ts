import { prisma } from '@/lib/prisma';
import { decryptSecret } from './secret';
import { effectiveDailyLimit } from './quota';
import { isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';

export async function hasSenderAccount(domain: string) {
  const accounts = await prisma.senderAccount.findMany({ where: { domain, isActive: true, consecutiveErrors: { lt: 3 } }, select: { fromEmail: true } });
  if (!accounts.length) return false;
  const identities = await prisma.senderIdentity.findMany({ where: { email: { in: accounts.map(a => a.fromEmail) }, status: 'VERIFIED', emailVerifiedAt: { not: null }, domain: { domain, status: 'VERIFIED', verifiedForSending: true } }, select: { domain: { select: { status: true, lastDnsResults: true, lastCheckedAt: true } } } });
  return identities.some(identity => identity.domain.lastCheckedAt && Date.now() - identity.domain.lastCheckedAt.getTime() <= 7 * 86400_000 && isDomainVerifiedForCurrentProvider(identity.domain, 'smtp'));
}

export async function reserveSenderAccount(domain: string) {
  const now = new Date();
  const hourStart = new Date(now); hourStart.setUTCMinutes(0, 0, 0);
  const dayStart = new Date(now); dayStart.setUTCHours(0, 0, 0, 0);
  const candidates = await prisma.senderAccount.findMany({ where: { domain, isActive: true, consecutiveErrors: { lt: 3 } }, orderBy: [{ usageDaySent: 'asc' }, { usageHourSent: 'asc' }, { createdAt: 'asc' }] });
  for (const account of candidates) {
    const identity = await prisma.senderIdentity.findFirst({
      where: { email: account.fromEmail, status: 'VERIFIED', emailVerifiedAt: { not: null }, domain: { domain, status: 'VERIFIED', verifiedForSending: true } },
      select: { domain: { select: { status: true, lastDnsResults: true, lastCheckedAt: true } } },
    });
    if (!identity || !identity.domain.lastCheckedAt || Date.now() - identity.domain.lastCheckedAt.getTime() > 7 * 86400_000 || !isDomainVerifiedForCurrentProvider(identity.domain, 'smtp')) continue;
    let daySent = account.usageDaySent;
    let hourSent = account.usageHourSent;
    if (account.usageDayStartedAt < dayStart) {
      await prisma.senderAccount.updateMany({ where: { id: account.id, usageDayStartedAt: { lt: dayStart } }, data: { usageDayStartedAt: dayStart, usageDaySent: 0 } });
      daySent = 0;
    }
    if (account.usageHourStartedAt < hourStart) {
      await prisma.senderAccount.updateMany({ where: { id: account.id, usageHourStartedAt: { lt: hourStart } }, data: { usageHourStartedAt: hourStart, usageHourSent: 0 } });
      hourSent = 0;
    }
    const limit = effectiveDailyLimit({ dailyLimit: account.dailyLimit, warmupStartedAt: account.warmupStartedAt, now });
    if (daySent >= limit || hourSent >= account.hourlyLimit) continue;
    const reserved = await prisma.senderAccount.updateMany({ where: { id: account.id, isActive: true, usageDaySent: { lt: limit }, usageHourSent: { lt: account.hourlyLimit } }, data: { usageDaySent: { increment: 1 }, usageHourSent: { increment: 1 } } });
    if (!reserved.count) continue;
    return { id: account.id, host: account.host, port: account.port, username: account.username, password: decryptSecret(account.passwordEncrypted, account.passwordIv), fromName: account.fromName, fromEmail: account.fromEmail };
  }
  return null;
}
