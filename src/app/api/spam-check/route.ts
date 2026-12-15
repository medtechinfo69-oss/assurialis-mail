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
  let consumer = Boolean(email && isConsumerMailbox(process.env.SMTP_HOST || '', email));

  try {
    if (domainPart) {
      const domain = await prisma.sendingDomain.findUnique({ where: { domain: domainPart } });
      if (domain) senderDomainVerified = isDomainVerifiedForCurrentProvider(domain);
    }
    const account = email
      ? await prisma.smtpAccount.findUnique({ where: { fromEmail: email }, select: { id: true, host: true, fromEmail: true } })
      : null;
    if (account) {
      hasSmtpAccount = true;
      consumer = isConsumerMailbox(account.host, account.fromEmail);
    } else if (process.env.SMTP_HOST && process.env.SMTP_PASSWORD) {
      hasSmtpAccount = true;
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
    imageCount: data.imageCount,
  });

  return NextResponse.json({ analysis, checkedEmail: email || null });
}
