import { DomainStatus, Prisma, SendingDomain } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { buildDnsRecords, checkDnsRecords, type DnsCheck, type ManualDkimRecord } from '@/lib/domains';
import { ensureSesIdentity, getSesIdentity } from '@/lib/ses';

export type MailProvider = 'ses' | 'smtp';
export type DomainCheckResults = {
  provider: MailProvider;
  checkedAt: string;
  ready: boolean;
  checks: DnsCheck[];
  ses: {
    configured: boolean;
    verificationStatus: string;
    dkimStatus: string;
    verifiedForSending: boolean;
  } | null;
};

export function getMailProvider(): MailProvider {
  const provider = (process.env.MAIL_PROVIDER || 'ses').trim().toLowerCase();
  if (provider !== 'ses' && provider !== 'smtp') throw new Error('MAIL_PROVIDER doit valoir « ses » ou « smtp ».');
  return provider;
}

function isAppUrlConfigured() {
  const raw = process.env.APP_URL?.trim() || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '');
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return !url.username && !url.password && (process.env.NODE_ENV !== 'production' || url.protocol === 'https:');
  } catch { return false; }
}

export function getProviderConfiguration() {
  const provider = getMailProvider();
  const appUrlConfigured = isAppUrlConfigured();
  const sesFrom = process.env.SENDER_VERIFICATION_FROM?.trim() || process.env.SES_FROM_EMAIL?.trim();
  const smtpFrom = process.env.SENDER_VERIFICATION_FROM?.trim() || process.env.SMTP_FROM_EMAIL?.trim();
  const sesReady = Boolean(process.env.SES_ACCESS_KEY?.trim() && process.env.SES_SECRET_KEY?.trim() && sesFrom && appUrlConfigured);
  const smtpPort = Number(process.env.SMTP_PORT);
  const smtpReady = Boolean(
    process.env.SMTP_HOST?.trim() && Number.isInteger(smtpPort) && smtpPort > 0 && smtpPort <= 65535 &&
    process.env.SMTP_USER?.trim() && process.env.SMTP_PASSWORD && smtpFrom && appUrlConfigured,
  );
  return {
    provider,
    region: provider === 'ses' ? process.env.SES_REGION || 'eu-west-1' : null,
    configured: provider === 'ses' ? sesReady : smtpReady,
    appUrlConfigured,
    senderVerificationFrom: (provider === 'ses'
      ? process.env.SENDER_VERIFICATION_FROM || process.env.SES_FROM_EMAIL
      : process.env.SENDER_VERIFICATION_FROM || process.env.SMTP_FROM_EMAIL)?.trim() || null,
    smtpSpfIncludeConfigured: Boolean(process.env.SMTP_SPF_INCLUDE?.trim()),
    trackingTargetConfigured: Boolean(process.env.TRACKING_CNAME_TARGET?.trim()),
  };
}

export function parseManualDkimRecords(value: Prisma.JsonValue | null): ManualDkimRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const record = item as Record<string, Prisma.JsonValue>;
      if (typeof record.host === 'string' && typeof record.value === 'string' && (record.type === 'TXT' || record.type === 'CNAME')) {
        return [{ host: record.host, value: record.value, type: record.type }];
      }
    }
    return [];
  });
}

export function getSavedChecks(value: Prisma.JsonValue | null): DnsCheck[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const checks = (value as Record<string, Prisma.JsonValue>).checks;
  if (!Array.isArray(checks)) return [];
  return checks.filter((item): item is Prisma.JsonObject => Boolean(item && typeof item === 'object' && !Array.isArray(item))) as unknown as DnsCheck[];
}

export function isDomainReadyFromChecks(checks: DnsCheck[]) {
  const required = checks.filter((check) => ['SPF', 'DKIM', 'DMARC'].includes(check.purpose));
  return required.length >= 3 && required.every((check) => check.available && check.ok);
}

export async function refreshSendingDomain(domain: SendingDomain, ensureSes = false): Promise<DomainCheckResults> {
  const provider = getMailProvider();
  let sesInfo: Awaited<ReturnType<typeof getSesIdentity>> | null = null;
  let dkimTokens = domain.dkimTokens;
  let sesVerificationStatus = provider === 'ses' ? domain.sesVerificationStatus : null;
  let sesDkimStatus = provider === 'ses' ? domain.sesDkimStatus : null;
  let verifiedForSending = false;

  if (provider === 'ses') {
    sesInfo = ensureSes ? await ensureSesIdentity(domain.domain) : await getSesIdentity(domain.domain);
    if (sesInfo.configured) {
      dkimTokens = sesInfo.tokens;
      sesVerificationStatus = sesInfo.verificationStatus;
      sesDkimStatus = sesInfo.dkimStatus;
      verifiedForSending = sesInfo.verifiedForSending;
    }
  }

  const records = buildDnsRecords({
    domain: domain.domain,
    dkimTokens,
    manualDkimRecords: parseManualDkimRecords(domain.manualDkimRecords),
    trackingDomain: domain.trackingDomain,
    bimiLogoUrl: domain.bimiLogoUrl,
    bimiVmcUrl: domain.bimiVmcUrl,
  });
  const checks = await checkDnsRecords(records);
  const dnsReady = isDomainReadyFromChecks(checks);
  const providerReady = provider === 'ses'
    ? Boolean(sesInfo?.configured && sesInfo.verifiedForSending && sesInfo.dkimStatus === 'SUCCESS')
    : true;
  const ready = dnsReady && providerReady;
  const status: DomainStatus = ready ? 'VERIFIED' : provider === 'ses' && sesInfo?.verificationStatus === 'FAILED' ? 'FAILED' : 'PENDING';
  const checkedAt = new Date().toISOString();
  const results: DomainCheckResults = {
    provider,
    checkedAt,
    ready,
    checks,
    ses: sesInfo ? {
      configured: sesInfo.configured,
      verificationStatus: sesInfo.verificationStatus,
      dkimStatus: sesInfo.dkimStatus,
      verifiedForSending: sesInfo.verifiedForSending,
    } : null,
  };
  await prisma.sendingDomain.update({
    where: { id: domain.id },
    data: {
      dkimTokens,
      sesVerificationStatus,
      sesDkimStatus,
      verifiedForSending,
      status,
      lastDnsResults: results as unknown as Prisma.InputJsonValue,
      lastCheckedAt: checkedAt,
    },
  });
  return results;
}

export function isDomainVerifiedForCurrentProvider(domain: Pick<SendingDomain, 'status' | 'lastDnsResults'>, providerOverride?: string) {
  if (domain.status !== 'VERIFIED') return false;
  const provider = providerOverride ?? getMailProvider();
  if (!domain.lastDnsResults || typeof domain.lastDnsResults !== 'object' || Array.isArray(domain.lastDnsResults)) return false;
  const result = domain.lastDnsResults as Record<string, Prisma.JsonValue>;
  return result.provider === provider && result.ready === true;
}

export function buildDomainView(domain: SendingDomain) {
  const provider = getMailProvider();
  const checks = getSavedChecks(domain.lastDnsResults);
  const recordInputs = buildDnsRecords({
    domain: domain.domain,
    dkimTokens: domain.dkimTokens,
    manualDkimRecords: parseManualDkimRecords(domain.manualDkimRecords),
    trackingDomain: domain.trackingDomain,
    bimiLogoUrl: domain.bimiLogoUrl,
    bimiVmcUrl: domain.bimiVmcUrl,
  });
  const last = (domain.lastDnsResults && typeof domain.lastDnsResults === 'object' && !Array.isArray(domain.lastDnsResults))
    ? domain.lastDnsResults as Record<string, Prisma.JsonValue>
    : null;
  const configurationCurrent = isDomainVerifiedForCurrentProvider(domain);
  return {
    ...domain,
    status: domain.status === 'VERIFIED' && !configurationCurrent ? 'PENDING' as const : domain.status,
    configurationCurrent,
    provider,
    records: recordInputs.map((record) => ({
      ...record,
      check: checks.find((check) => check.key === record.key) ?? null,
    })),
    lastCheck: last ? {
      checkedAt: typeof last.checkedAt === 'string' ? last.checkedAt : null,
      ready: last.ready === true,
    } : null,
  };
}
