import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { createSmsProvider, getConfiguredSmsProvider, isPermanentSmsSendError, smsSegments } from '@/lib/sms';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function resolveTemplateVariables(value: unknown, firstName: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, raw]) => [
    key,
    String(raw ?? '').replace(/\{\{?prenom\}?\}/gi, firstName),
  ]));
}

export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const campaigns = await prisma.smsCampaign.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { messages: true } }, messages: { select: { status: true } } },
    });
    return NextResponse.json({ campaigns: campaigns.map((campaign) => ({
      ...campaign,
      stats: campaign.messages.reduce<Record<string, number>>((stats, message) => {
        const key = message.status.toLowerCase();
        stats[key] = (stats[key] ?? 0) + 1;
        return stats;
      }, {}),
      messages: undefined,
    })) });
  } catch {
    return NextResponse.json({ error: 'Impossible de charger les campagnes SMS.' }, { status: 500 });
  }
}

const campaignInput = z.object({
  name: z.string().trim().min(1).max(160),
  message: z.string().trim().max(1900).default(''),
  senderId: z.string().trim().regex(/^(?:\+[1-9]\d{7,14}|[A-Za-z0-9]{1,11})$/),
  contentSid: z.string().trim().regex(/^(?:HX[a-fA-F0-9]{32}|NAME:[a-z0-9_]{1,80})$/i).optional(),
  contentVariables: z.record(z.string(), z.string().max(500)).optional(),
  listId: z.string().min(1).optional(),
  contactIds: z.array(z.string().min(1)).max(1000).optional(),
}).refine((data) => Boolean(data.listId) !== Boolean(data.contactIds?.length), {
  message: 'Choisissez une liste ou des contacts, pas les deux.',
}).refine((data) => Boolean(data.contentSid || data.message), {
  message: 'Saisissez un texte ou choisissez un modèle Twilio.',
});

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = campaignInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Nom, texte, sender ID ou audience invalide.' }, { status: 422 });

  try {
    const contacts = parsed.data.listId
      ? (await prisma.contactListMember.findMany({ where: { listId: parsed.data.listId }, include: { contact: true } })).map(({ contact }) => contact)
      : await prisma.contact.findMany({ where: { id: { in: parsed.data.contactIds ?? [] } } });
    if (parsed.data.contactIds && contacts.length !== new Set(parsed.data.contactIds).size) {
      return NextResponse.json({ error: 'Un ou plusieurs contacts sélectionnés sont introuvables.' }, { status: 422 });
    }
    if (!contacts.length) return NextResponse.json({ error: 'Cette audience ne contient aucun contact.' }, { status: 422 });

    const missingConsent: string[] = [];
    const withPhone: Array<{ contactId: string; phone: string; firstName: string }> = [];
    let missingPhone = 0;
    for (const contact of contacts) {
      if (!contact.consentAt || !contact.consentSource || !contact.consentTextVersion) {
        missingConsent.push(`${contact.prenom} ${contact.nom} <${contact.email}>`.trim());
        continue;
      }
      const phone = contact.phone?.trim() ?? '';
      if (!/^\+[1-9]\d{7,14}$/.test(phone)) { missingPhone += 1; continue; }
      withPhone.push({ contactId: contact.id, phone, firstName: contact.prenom });
    }
    if (missingConsent.length) return NextResponse.json({
      error: 'Consentement SMS incomplet : ajoutez la source, la date et la version du texte pour chaque contact. La campagne est bloquée.',
      consentMissing: missingConsent,
    }, { status: 422 });

    const suppressedRows = withPhone.length
      ? await prisma.suppressionEntry.findMany({ where: { channel: 'SMS', address: { in: withPhone.map(({ phone }) => phone) } }, select: { address: true } })
      : [];
    const suppressed = new Set(suppressedRows.map(({ address }) => address));
    const prepared = withPhone.filter(({ phone }) => !suppressed.has(phone)).map(({ contactId, phone, firstName }) => ({
      contactId,
      phone,
      body: `${parsed.data.message.replaceAll('{prenom}', firstName || '')}${/STOP SMS/i.test(parsed.data.message) ? '' : '\nSTOP SMS'}`,
    }));
    if (!prepared.length) return NextResponse.json({
      error: `Aucun destinataire éligible. Vérifiez les numéros au format international et les suppressions SMS. ${missingPhone ? `${missingPhone} contact(s) sans numéro valide.` : ''}`.trim(),
      skippedWithoutPhone: missingPhone,
      suppressed: suppressed.size,
    }, { status: 422 });

    const campaign = await prisma.smsCampaign.create({ data: {
      name: parsed.data.name,
      message: parsed.data.message,
      senderId: parsed.data.senderId,
      contentSid: parsed.data.contentSid ?? null,
      contentVariables: parsed.data.contentVariables ?? undefined,
      listId: parsed.data.listId ?? null,
      scheduledAt: null,
      status: 'SENDING',
      totalCount: prepared.length,
    } });
    const rows = prepared.map((row) => ({ ...row, campaignId: campaign.id, provider: process.env.SMS_PROVIDER ?? 'twilio' }));
    await prisma.smsMessage.createMany({ data: rows, skipDuplicates: true });

    // Send the first batch before returning; the scheduled worker handles the remaining queue.
    let sentImmediately = 0;
    let immediateFailures = 0;
    const immediateErrors: string[] = [];
    {
      const configured = await getConfiguredSmsProvider();
      const provider = createSmsProvider(configured.kind, configured.credentials);
      const immediateBatch = await prisma.smsMessage.findMany({
        where: { campaignId: campaign.id, status: 'QUEUED', attempts: 0 },
        orderBy: { createdAt: 'asc' },
        take: 20,
      });
      for (const message of immediateBatch) {
        const lock = await prisma.smsMessage.updateMany({
          where: { id: message.id, status: 'QUEUED', attempts: 0 },
          data: { status: 'PROCESSING', attempts: { increment: 1 } },
        });
        if (!lock.count) continue;
        try {
          const currentContact = await prisma.contact.findUnique({
            where: { id: message.contactId },
            select: { consentAt: true, consentSource: true, consentTextVersion: true, prenom: true },
          });
          if (!currentContact?.consentAt || !currentContact.consentSource || !currentContact.consentTextVersion) {
            await prisma.smsMessage.update({ where: { id: message.id }, data: { status: 'SUPPRESSED', lastError: 'Consent evidence missing at send time' } });
            continue;
          }
          if (await prisma.suppressionEntry.findFirst({ where: { channel: 'SMS', address: message.phone } })) {
            await prisma.smsMessage.update({ where: { id: message.id }, data: { status: 'UNDELIVERED', lastError: 'Suppressed' } });
            continue;
          }
          const result = await provider.send(message.phone, message.body, campaign.senderId, campaign.contentSid ? { contentSid: campaign.contentSid, contentVariables: resolveTemplateVariables(campaign.contentVariables, currentContact.prenom) } : undefined);
          await prisma.smsMessage.update({ where: { id: message.id }, data: { status: 'SENT', provider: configured.kind, providerId: result.id, sentAt: new Date() } });
          await prisma.smsCampaign.update({ where: { id: campaign.id }, data: { sentCount: { increment: 1 }, status: 'SENDING' } });
          sentImmediately += 1;
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message.slice(0, 480) : 'Provider error';
          const permanent = isPermanentSmsSendError(error);
          await prisma.smsMessage.update({
            where: { id: message.id },
            data: { status: permanent ? 'FAILED' : 'QUEUED', lastError: errorMessage },
          });
          if (permanent) await prisma.smsCampaign.update({ where: { id: campaign.id }, data: { failedCount: { increment: 1 } } });
          immediateFailures += 1;
          immediateErrors.push(permanent && isPermanentSmsSendError(error)
            ? campaign.contentSid?.startsWith('NAME:')
              ? `${errorMessage}. Twilio rejected the predefined template name “${campaign.contentSid.slice('NAME:'.length)}”. Only template names enabled for this trial account can be used.`
              : campaign.contentSid
                ? `${errorMessage}. Twilio did not accept this Content SID for the trial account. Choose a predefined SMS template exposed by Twilio Content API, or use a Twilio account that permits custom messages.`
              : `${errorMessage}. This campaign is sending custom SMS text. Select a predefined Twilio Content template or use an account that permits custom messages.`
            : errorMessage.slice(0, 300));
        }
      }
    }

    const pending = await prisma.smsMessage.count({ where: { campaignId: campaign.id, status: { in: ['QUEUED', 'PROCESSING'] } } });
    const finalStatus = pending > 0 ? 'SENDING' : sentImmediately > 0 ? 'COMPLETED' : 'FAILED';
    await prisma.smsCampaign.update({ where: { id: campaign.id }, data: { status: finalStatus } });
    await prisma.activityLog.create({
      data: { actor: user.email, action: 'sms.campaign.created', entity: 'SmsCampaign', entityId: campaign.id, metadata: { queued: rows.length, sentImmediately, immediateFailures, audience: parsed.data.listId ? 'list' : 'selected_contacts' } },
    });
    return NextResponse.json({
      campaign: { ...campaign, status: finalStatus },
      queued: rows.length,
      sentImmediately,
      pending,
      immediateFailures,
      immediateErrors,
      skippedWithoutPhone: missingPhone,
      suppressed: suppressed.size,
      estimate: { ...smsSegments(`${parsed.data.message}\nSTOP SMS`), recipients: rows.length },
    }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Impossible de créer la campagne SMS. Vérifiez les migrations.' }, { status: 500 });
  }
}
