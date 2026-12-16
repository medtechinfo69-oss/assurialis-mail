import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { analyzeSpamRisk } from '@/lib/spam-checker';
import { isConsumerMailbox } from '@/lib/email/smtp-accounts';
import { isDomainVerifiedForCurrentProvider } from '@/lib/domain-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  subject: z.string().max(300).default(''),
  preheader: z.string().max(300).default(''),
  bodyText: z.string().max(20_000).default(''),
  fromEmail: z.string().max(320).optional().default(''),
  fromName: z.string().max(120).optional().default('Assurialis'),
  imageCount: z.number().int().min(0).max(50).optional().default(0),
});

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Contenu invalide pour l’analyse anti-spam.' }, { status: 422 });
  }
  const data = parsed.data;
  const email = (data.fromEmail || process.env.SMTP_FROM_EMAIL || '').trim().toLowerCase();
  const domainPart = email.split('@')[1] ?? '';

  let senderDomainVerified: boolean | null = null;
  let hasSmtpAccount = false;
  let enabledSmtpCount = 0;
  let dailyCapacity = 0;
  let consumer = Boolean(email && isConsumerMailbox(process.env.SMTP_HOST || '', email));

  try {
    if (domainPart) {
      const domain = await prisma.sendingDomain.findUnique({ where: { domain: domainPart } });
      if (domain) senderDomainVerified = isDomainVerifiedForCurrentProvider(domain);
    }
    const enabledAccounts = await prisma.smtpAccount.findMany({
      where: { isEnabled: true },
      select: { id: true, host: true, fromEmail: true, dailyLimit: true },
    });
    enabledSmtpCount = enabledAccounts.length;
    dailyCapacity = enabledAccounts.reduce((s, a) => s + a.dailyLimit, 0);
    const matched = email ? enabledAccounts.find((a) => a.fromEmail === email) : null;
    if (matched) {
      hasSmtpAccount = true;
      consumer = isConsumerMailbox(matched.host, matched.fromEmail);
    }
    const envReady = Boolean(process.env.SMTP_HOST && process.env.SMTP_PASSWORD && process.env.SMTP_FROM_EMAIL);
    if (envReady) {
      hasSmtpAccount = true;
      const envEmail = process.env.SMTP_FROM_EMAIL!.trim().toLowerCase();
      if (!enabledAccounts.some((a) => a.fromEmail === envEmail)) {
        enabledSmtpCount += 1;
        dailyCapacity += 400;
      }
    }
  } catch {
    // Non-blocking enrichment
  }

  const analysis = analyzeSpamRisk({
    subject: data.subject,
    preheader: data.preheader,
    bodyText: data.bodyText,
    fromEmail: email,
    fromName: data.fromName,
    hasUnsubscribe: true,
    senderDomainVerified,
    isConsumerMailbox: consumer,
    hasSmtpAccount,
    enabledSmtpCount,
    dailyCapacity,
    imageCount: data.imageCount,
  });

  return NextResponse.json({ analysis, checkedEmail: email || null });
}
