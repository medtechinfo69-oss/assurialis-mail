import { prisma } from '@/lib/prisma';
import { getSmsProvider } from '@/lib/sms';
import { e164, PermanentSmsError, TemporarySmsError } from '@/lib/sms/provider';
import { smsSegments } from '@/lib/sms/segments';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export async function dispatchSmsCampaigns({ campaignId, batchSize = Number(process.env.SMS_BATCH_SIZE || 15), delayMs = Number(process.env.SMS_SEND_DELAY_MS || 500) }: { campaignId?: string; batchSize?: number; delayMs?: number } = {}) {
  const now = new Date();
  const prepareBatchSize = Math.max(1, Math.min(1000, Number(process.env.SMS_PREPARE_BATCH_SIZE) || 500));
  await prisma.smsMessage.updateMany({ where: { status: 'PROCESSING', updatedAt: { lt: new Date(Date.now() - 10 * 60_000) } }, data: { status: 'QUEUED', nextAttemptAt: now, error: 'Récupéré après interruption du worker.' } });
  const due = await prisma.smsCampaign.findMany({ where: { status: { in: ['SCHEDULED', 'SENDING'] }, OR: [{ AND: [{ status: 'SCHEDULED' }, { prepareDone: false }] }, { scheduledAt: { lte: now } }], ...(campaignId ? { id: campaignId } : {}) }, select: { id: true, senderId: true, provider: true, message: true, listId: true, prepareCursorId: true, prepareDone: true, status: true, scheduledAt: true }, take: 10 });
  let processed = 0;
  for (const campaign of due) {
    if (!campaign.prepareDone) {
      if (!campaign.listId) { await prisma.smsCampaign.update({ where: { id: campaign.id }, data: { status: 'FAILED' } }); continue; }
      const contacts = await prisma.contact.findMany({ where: { lists: { some: { listId: campaign.listId } }, ...(campaign.prepareCursorId ? { id: { gt: campaign.prepareCursorId } } : {}), status: 'ACTIVE', phoneNumber: { not: null }, consentAt: { not: null }, consentSource: { not: null }, consentRecords: { some: { noticeAcknowledged: true, partnerOptIn: true, smsOptIn: true } }, suppressionEntries: { none: { channel: 'SMS' } } }, orderBy: { id: 'asc' }, take: prepareBatchSize, select: { id: true, phoneNumber: true, prenom: true, nom: true } });
      if (contacts.length) await prisma.smsMessage.createMany({ data: contacts.map(contact => {
        const personalized = campaign.message.replace(/\{\{?\s*(prenom|nom)\s*\}?\}/gi, (_match: string, key: string) => key.toLowerCase() === 'prenom' ? contact.prenom : contact.nom);
        const body = `${personalized}\nSTOP SMS pour vous désinscrire.`;
        return { campaignId: campaign.id, contactId: contact.id, phoneNumber: contact.phoneNumber!, body, provider: campaign.provider, segments: smsSegments(body).segments };
      }), skipDuplicates: true });
      const cursor = contacts.at(-1)?.id ?? campaign.prepareCursorId ?? null;
      await prisma.smsCampaign.update({ where: { id: campaign.id }, data: { prepareCursorId: cursor, prepareDone: contacts.length < prepareBatchSize } });
      continue;
    }
    if (campaign.status === 'SCHEDULED' && campaign.scheduledAt && campaign.scheduledAt > new Date()) continue;
    await prisma.smsCampaign.updateMany({ where: { id: campaign.id, status: 'SCHEDULED' }, data: { status: 'SENDING' } });
    const messages = await prisma.smsMessage.findMany({ where: { campaignId: campaign.id, status: 'QUEUED', nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: 'asc' }, take: Math.min(50, Math.max(1, batchSize)), include: { contact: { select: { id: true, phoneNumber: true, prenom: true, nom: true, status: true, consentAt: true, consentSource: true, consentRecords: { orderBy: { recordedAt: 'desc' }, take: 1 } } } } });
    for (const msg of messages) {
      const providerSettings = await prisma.messagingProvider.findUnique({ where: { channel_provider: { channel: 'SMS', provider: msg.provider } }, select: { dailyLimit: true, monthlyLimit: true } });
      const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
      const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
      const [dailyUsage, monthlyUsage] = await Promise.all([
        prisma.smsMessage.count({ where: { provider: msg.provider, status: { in: ['SENT', 'DELIVERED', 'FAILED', 'UNDELIVERED'] }, sentAt: { gte: dayStart } } }),
        prisma.smsMessage.count({ where: { provider: msg.provider, status: { in: ['SENT', 'DELIVERED', 'FAILED', 'UNDELIVERED'] }, sentAt: { gte: monthStart } } }),
      ]);
      if ((providerSettings?.dailyLimit && dailyUsage >= providerSettings.dailyLimit) || (providerSettings?.monthlyLimit && monthlyUsage >= providerSettings.monthlyLimit)) break;
      const claim = await prisma.smsMessage.updateMany({ where: { id: msg.id, status: 'QUEUED' }, data: { status: 'PROCESSING', attempts: { increment: 1 } } });
      if (!claim.count) continue;
      processed++;
      const phone = msg.contact.phoneNumber;
      const contactConsent = msg.contact.consentRecords[0];
      const suppressed = await prisma.suppressionEntry.findUnique({ where: { channel_value: { channel: 'SMS', value: msg.phoneNumber } }, select: { id: true } });
      if (msg.contact.status !== 'ACTIVE' || !phone || !e164(phone) || phone !== msg.phoneNumber || !msg.contact.consentAt || !msg.contact.consentSource || contactConsent?.smsOptIn !== true || suppressed) {
        await prisma.smsMessage.update({ where: { id: msg.id }, data: { status: 'SUPPRESSED', error: suppressed ? 'SMS désactivé (STOP).' : 'Consentement SMS, numéro ou statut non valide.' } });
        continue;
      }
      try {
        let provider = getSmsProvider(msg.provider);
        let receipt;
        try { receipt = await provider.send({ to: msg.phoneNumber, from: campaign.senderId, body: msg.body }); }
        catch (error) {
          const fallback = await prisma.messagingProvider.findFirst({ where: { channel: 'SMS', isFallback: true, configured: true }, select: { provider: true } });
          if (!(error instanceof PermanentSmsError) || !fallback || fallback.provider === msg.provider) throw error;
          provider = getSmsProvider(fallback.provider);
          receipt = await provider.send({ to: msg.phoneNumber, from: campaign.senderId, body: msg.body });
        }
        await prisma.$transaction(async tx => {
          const changed = await tx.smsMessage.updateMany({ where: { id: msg.id, status: 'PROCESSING' }, data: { status: 'SENT', provider: provider.name, providerMessageId: receipt.providerMessageId || null, sentAt: new Date(), error: null } });
          if (changed.count) await tx.smsCampaign.update({ where: { id: campaign.id }, data: { sentCount: { increment: 1 } } });
          await tx.sendLog.create({ data: { actor: 'sms-worker', channel: 'SMS', campaignId: campaign.id, recipient: msg.phoneNumber, provider: provider.name, status: 'SENT' } });
        });
      } catch (error) {
        const retry = error instanceof TemporarySmsError && msg.attempts < 4;
        const delay = Math.min(60 * 60_000, 30_000 * (2 ** Math.max(0, msg.attempts - 1)));
        const message = (error instanceof Error ? error.message : 'SMS provider error').slice(0, 500);
        await prisma.$transaction(async tx => {
          await tx.smsMessage.update({ where: { id: msg.id }, data: { status: retry ? 'QUEUED' : 'FAILED', nextAttemptAt: retry ? new Date(Date.now() + delay) : now, error: message } });
          if (!retry) await tx.smsCampaign.update({ where: { id: campaign.id }, data: { failedCount: { increment: 1 } } });
          await tx.sendLog.create({ data: { actor: 'sms-worker', channel: 'SMS', campaignId: campaign.id, recipient: msg.phoneNumber, provider: msg.provider, status: retry ? 'RETRY' : 'FAILED', error: message } });
        });
      }
      if (delayMs > 0) await pause(Math.min(delayMs, 10_000));
    }
    const remaining = await prisma.smsMessage.count({ where: { campaignId: campaign.id, status: { in: ['QUEUED', 'PROCESSING'] } } });
    if (!remaining) await prisma.smsCampaign.update({ where: { id: campaign.id }, data: { status: 'COMPLETED' } });
    const stats = await prisma.smsMessage.groupBy({ by: ['status'], where: { campaignId: campaign.id }, _sum: { segments: true } });
    const delivered = await prisma.smsMessage.count({ where: { campaignId: campaign.id, status: 'DELIVERED' } });
    if (delivered) await prisma.smsCampaign.update({ where: { id: campaign.id }, data: { deliveredCount: delivered } });
    void stats;
  }
  return { campaigns: due.length, processed };
}
