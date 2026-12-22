import { NextRequest, NextResponse } from 'next/server';
import { resolveMx, resolveTxt } from 'node:dns/promises';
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

  let senderDns: { domain: string; mx: boolean | null; spf: boolean | null; dmarc: boolean | null; dkim: 'not-checked'; notes: string[] } | null = null;
  if (domainPart && /^[a-z0-9.-]+$/i.test(domainPart)) {
    const [mxRecords, txtRecords, dmarcRecords] = await Promise.allSettled([
      resolveMx(domainPart), resolveTxt(domainPart), resolveTxt(`_dmarc.${domainPart}`),
    ]);
    const mx = mxRecords.status === 'fulfilled' && mxRecords.value.length > 0;
    const rootTxt = txtRecords.status === 'fulfilled' ? txtRecords.value.flat().join(' ').toLowerCase() : '';
    const dmarcTxt = dmarcRecords.status === 'fulfilled' ? dmarcRecords.value.flat().join(' ').toLowerCase() : '';
    const spf = /(?:^|\s)v=spf1(?:\s|$)/i.test(rootTxt);
    const dmarc = /(?:^|\s)v=dmarc1(?:\s|$)/i.test(dmarcTxt);
    const notes = [];
    if (!mx) notes.push('Aucun enregistrement MX public détecté pour le domaine expéditeur.');
    if (!spf) notes.push('Aucun enregistrement SPF trouvé à la racine du domaine.');
    if (!dmarc) notes.push('Aucun enregistrement DMARC trouvé sur _dmarc.');
    notes.push('DKIM et placement réel en boîte de réception nécessitent un sélecteur DKIM et des tests auprès des fournisseurs destinataires; ils ne peuvent pas être confirmés par cette vérification.');
    senderDns = { domain: domainPart, mx, spf, dmarc, dkim: 'not-checked', notes };
  }
  return NextResponse.json({ analysis, checkedEmail: email || null, senderDns });
}
