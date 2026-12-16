import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { decryptSecret } from '@/lib/security';
import {
  formatSmtpError,
  getEnvSmtpTransport,
  sendQuickSmtpEmail,
} from '@/lib/email/smtp-accounts';
import { resolveVpnProxyForAccount } from '@/lib/network/vpn-store';
import type { ResolvedProxyTarget } from '@/lib/network/vpn-proxy';
import {
  AUTOMATION_TRIGGER_INFO,
  renderAutomationText,
  type AutomationTrigger,
} from '@/lib/automations';

export type ActiveSmtpTransport = {
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo: string | null;
  source: 'account' | 'env';
  label: string;
  proxy?: ResolvedProxyTarget | null;
};

export async function getActiveSmtpTransport(): Promise<ActiveSmtpTransport | null> {
  const account = await prisma.smtpAccount.findFirst({
    where: { isEnabled: true },
    orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
  });
  if (account?.encryptedPassword && account.fromEmail) {
    try {
      const { proxy } = await resolveVpnProxyForAccount({
        fromEmail: account.fromEmail,
        host: account.host,
        providerPreset: account.providerPreset,
        vpnMode: (account as { vpnMode?: string }).vpnMode ?? 'auto',
      });
      return {
        host: account.host,
        port: account.port,
        username: account.username,
        password: decryptSecret(account.encryptedPassword),
        fromEmail: account.fromEmail,
        fromName: account.fromName || 'Assurialis',
        replyTo: account.replyTo || account.fromEmail,
        source: 'account',
        label: account.label,
        proxy,
      };
    } catch (error) {
      console.warn('Could not initialize default SMTP account transport:', error instanceof Error ? error.message : 'unknown');
    }
  }
  const env = getEnvSmtpTransport();
  if (env) {
    return {
      ...env,
      source: 'env',
      label: 'Compte serveur principal',
    };
  }
  return null;
}

type WorkflowCriteria = {
  id: string;
  trigger: AutomationTrigger | string;
  delayHours: number;
  threshold: number;
  listId: string | null;
};

export type MatchedContactRow = {
  id: string;
  email: string;
  prenom: string;
  nom: string;
  engagementScore: number;
  consentSource: string | null;
  createdAt: Date;
};

function baseContactWhere(listId: string | null): Prisma.ContactWhereInput {
  return {
    status: 'ACTIVE',
    ...(listId ? { lists: { some: { listId } } } : {}),
  };
}

export async function findMatchingContactsForWorkflow(
  workflow: WorkflowCriteria,
  take = 50,
): Promise<{ total: number; contacts: MatchedContactRow[] }> {
  const now = Date.now();
  const base = baseContactWhere(workflow.listId);
  const select = {
    id: true,
    email: true,
    prenom: true,
    nom: true,
    engagementScore: true,
    consentSource: true,
    createdAt: true,
  } satisfies Prisma.ContactSelect;

  if (workflow.trigger === 'ENGAGEMENT_THRESHOLD') {
    const where: Prisma.ContactWhereInput = {
      ...base,
      engagementScore: { gte: workflow.threshold },
    };
    const [total, contacts] = await Promise.all([
      prisma.contact.count({ where }),
      prisma.contact.findMany({ where, select, orderBy: { engagementScore: 'desc' }, take }),
    ]);
    return { total, contacts };
  }

  if (workflow.trigger === 'RENEWAL_ANNIVERSARY') {
    const cutoff = new Date(now - Math.max(0, workflow.delayHours) * 3600_000);
    const where: Prisma.ContactWhereInput = {
      ...base,
      OR: [
        { consentAt: { lte: cutoff } },
        { consentAt: null, createdAt: { lte: cutoff } },
      ],
    };
    const [total, contacts] = await Promise.all([
      prisma.contact.count({ where }),
      prisma.contact.findMany({ where, select, orderBy: { createdAt: 'asc' }, take }),
    ]);
    return { total, contacts };
  }

  if (workflow.trigger === 'OPENED_NO_CLICK') {
    const cutoff = new Date(now - Math.max(0, workflow.delayHours) * 3600_000);
    const where: Prisma.ContactWhereInput = {
      ...base,
      campaignDeliveries: {
        some: {
          events: { some: { type: 'OPEN', occurredAt: { lte: cutoff } } },
          NOT: { events: { some: { type: 'CLICK' } } },
        },
      },
    };
    const [total, contacts] = await Promise.all([
      prisma.contact.count({ where }),
      prisma.contact.findMany({ where, select, orderBy: { updatedAt: 'desc' }, take }),
    ]);
    return { total, contacts };
  }

  if (workflow.trigger === 'INACTIVE_DAYS') {
    const cutoff = new Date(now - Math.max(0, workflow.delayHours) * 3600_000);
    const where: Prisma.ContactWhereInput = {
      ...base,
      createdAt: { lte: cutoff },
      NOT: {
        campaignDeliveries: {
          some: { events: { some: { type: 'OPEN', occurredAt: { gte: cutoff } } } },
        },
      },
    };
    const [total, contacts] = await Promise.all([
      prisma.contact.count({ where }),
      prisma.contact.findMany({ where, select, orderBy: { createdAt: 'asc' }, take }),
    ]);
    return { total, contacts };
  }

  // Default: CONTACT_CREATED
  const [total, contacts] = await Promise.all([
    prisma.contact.count({ where: base }),
    prisma.contact.findMany({ where: base, select, orderBy: { createdAt: 'desc' }, take }),
  ]);
  return { total, contacts };
}

export async function executeWorkflowNow({
  workflowId,
  mode,
  testEmail,
  actorEmail,
  maxRecipients = 25,
}: {
  workflowId: string;
  mode: 'test' | 'send';
  testEmail?: string;
  actorEmail: string;
  maxRecipients?: number;
}) {
  const workflow = await prisma.automationWorkflow.findUnique({ where: { id: workflowId } });
  if (!workflow) throw new Error('Automatisation introuvable.');

  const smtp = await getActiveSmtpTransport();
  if (!smtp) {
    throw new Error('Aucun compte SMTP actif. Configurez votre compte e-mail dans Paramètres.');
  }

  if (mode === 'test') {
    const recipient = (testEmail || actorEmail).trim().toLowerCase();
    const sample = { prenom: 'Camille', nom: 'Martin', email: recipient };
    const subject = `[TEST] ${renderAutomationText(workflow.subject, sample)}`;
    const bodyText = renderAutomationText(workflow.bodyText, sample);
    try {
      await sendQuickSmtpEmail({
        host: smtp.host,
        port: smtp.port,
        username: smtp.username,
        password: smtp.password,
        fromEmail: smtp.fromEmail,
        fromName: smtp.fromName,
        replyTo: smtp.replyTo,
        to: recipient,
        subject,
        bodyText,
        proxy: smtp.proxy,
      });
    } catch (error) {
      throw new Error(formatSmtpError(error));
    }
    await prisma.activityLog.create({
      data: {
        actor: actorEmail,
        action: 'automation.test_sent',
        entity: 'AutomationWorkflow',
        entityId: workflow.id,
        metadata: { to: recipient, subject: workflow.subject, via: smtp.fromEmail },
      },
    });
    return { ok: true, mode: 'test' as const, sent: 1, failed: 0, matched: 1, via: smtp.fromEmail, recipient };
  }

  const safeCap = Math.max(1, Math.min(50, maxRecipients));
  const { total, contacts } = await findMatchingContactsForWorkflow(workflow, safeCap);
  if (!contacts.length) {
    return { ok: true, mode: 'send' as const, sent: 0, failed: 0, matched: 0, via: smtp.fromEmail };
  }

  const info = AUTOMATION_TRIGGER_INFO[workflow.trigger as AutomationTrigger];
  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  if (info?.isInternalAlert) {
    const leadLines = contacts
      .map((c) => `• ${c.prenom || '—'} ${c.nom || ''} <${c.email}> — Score ${c.engagementScore}/100`)
      .join('\n');
    const first = contacts[0]!;
    const subject = renderAutomationText(workflow.subject, first);
    const bodyText = `${renderAutomationText(workflow.bodyText, first)}\n\nContacts chauds détectés (${total}) :\n${leadLines}`;
    try {
      await sendQuickSmtpEmail({
        host: smtp.host,
        port: smtp.port,
        username: smtp.username,
        password: smtp.password,
        fromEmail: smtp.fromEmail,
        fromName: smtp.fromName,
        replyTo: smtp.replyTo,
        to: actorEmail,
        subject,
        bodyText,
        proxy: smtp.proxy,
      });
      sent = 1;
    } catch (error) {
      failed = 1;
      errors.push(formatSmtpError(error));
    }
  } else {
    for (const contact of contacts) {
      try {
        await sendQuickSmtpEmail({
          host: smtp.host,
          port: smtp.port,
          username: smtp.username,
          password: smtp.password,
          fromEmail: smtp.fromEmail,
          fromName: smtp.fromName,
          replyTo: smtp.replyTo,
          to: contact.email,
          subject: renderAutomationText(workflow.subject, contact),
          bodyText: renderAutomationText(workflow.bodyText, contact),
          proxy: smtp.proxy,
        });
        sent += 1;
      } catch (error) {
        failed += 1;
        if (errors.length < 3) errors.push(`${contact.email}: ${formatSmtpError(error)}`);
      }
    }
  }

  if (sent > 0) {
    await prisma.automationWorkflow.update({
      where: { id: workflow.id },
      data: { totalRuns: { increment: sent }, lastRunAt: new Date() },
    });
  }

  await prisma.activityLog.create({
    data: {
      actor: actorEmail,
      action: 'automation.executed',
      entity: 'AutomationWorkflow',
      entityId: workflow.id,
      metadata: { name: workflow.name, matched: total, sent, failed, via: smtp.fromEmail },
    },
  });

  return {
    ok: failed === 0 || sent > 0,
    mode: 'send' as const,
    sent,
    failed,
    matched: total,
    via: smtp.fromEmail,
    errors,
  };
}

export async function dispatchWelcomeAutomationsForContact({
  email,
  prenom,
  nom,
  listId,
}: {
  email: string;
  prenom: string;
  nom: string;
  listId: string | null;
}) {
  const workflows = await prisma.automationWorkflow.findMany({
    where: {
      enabled: true,
      trigger: 'CONTACT_CREATED',
      OR: [{ listId: null }, ...(listId ? [{ listId }] : [])],
    },
  });
  if (!workflows.length) return { sent: 0 };

  const smtp = await getActiveSmtpTransport();
  if (!smtp) return { sent: 0 };

  let sent = 0;
  for (const wf of workflows) {
    try {
      await sendQuickSmtpEmail({
        host: smtp.host,
        port: smtp.port,
        username: smtp.username,
        password: smtp.password,
        fromEmail: smtp.fromEmail,
        fromName: smtp.fromName,
        replyTo: smtp.replyTo,
        to: email,
        subject: renderAutomationText(wf.subject, { prenom, nom, email }),
        bodyText: renderAutomationText(wf.bodyText, { prenom, nom, email }),
        proxy: smtp.proxy,
      });
      sent += 1;
      await prisma.automationWorkflow.update({
        where: { id: wf.id },
        data: { totalRuns: { increment: 1 }, lastRunAt: new Date() },
      });
      await prisma.activityLog.create({
        data: {
          actor: 'automation-engine',
          action: 'automation.welcome_sent',
          entity: 'AutomationWorkflow',
          entityId: wf.id,
          metadata: { to: email, name: wf.name, via: smtp.fromEmail },
        },
      });
    } catch (error) {
      console.warn('Welcome automation send failed:', formatSmtpError(error));
    }
  }
  return { sent };
}
