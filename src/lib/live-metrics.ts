export type DeliveryStatusCounts = Record<string, number>;

export type LiveSmtpAccount = {
  id: string;
  label: string;
  fromEmail: string;
  fromName: string;
  dailyLimit: number;
  sentToday: number;
  remainingToday: number;
  isEnabled: boolean;
};

export type LiveCampaignItem = {
  id: string;
  name: string;
  subject: string | null;
  status: string;
  smtpAccountId: string | null;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  pendingCount: number;
  inFlightCount: number;
  remainingCount: number;
  progressPct: number;
  opens: number;
  clicks: number;
  lastError: string | null;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};

export type LiveEventItem = {
  id: string;
  campaignId: string;
  campaignName: string;
  contactEmail: string;
  contactName: string;
  type: string;
  source: string;
  url: string | null;
  occurredAt: string;
};

export type LiveActivityItem = {
  id: string;
  actor: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type LiveSnapshot = {
  serverTime: string;
  qstashConfigured: boolean;
  hasActiveWork: boolean;
  dueCampaignIds: string[];
  contacts: {
    total: number;
    active: number;
    unsubscribed: number;
    bounced: number;
    complained: number;
    flagged: number;
    hotLeads: number;
  };
  smtp: {
    count: number;
    dailyCapacity: number;
    sentToday: number;
    remainingToday: number;
    autoRotateSentToday: number;
    envFromEmail: string | null;
    accounts: LiveSmtpAccount[];
  };
  sendingQueue: {
    activeCampaignsCount: number;
    pausedCampaignsCount: number;
    totalRecipientsActive: number;
    sentActive: number;
    failedActive: number;
    skippedActive: number;
    pendingDeliveries: number;
    inFlightDeliveries: number;
    remainingActive: number;
    sentLast60s: number;
    etaMinutes: number | null;
  };
  today: {
    sent: number;
    delivered: number;
    opens: number;
    clicks: number;
    bounces: number;
    complained: number;
    unsubscribed: number;
    failed: number;
  };
  totals: {
    campaignCount: number;
    templateCount: number;
    domainCount: number;
    sentAll: number;
    failedAll: number;
    skippedAll: number;
    opensAll: number;
    clicksAll: number;
  };
  deliverability: {
    warmupEnabled: boolean;
    hourlyLimit: number;
    sentThisHour: number;
    remainingThisHour: number;
    dailyLimitBucket: number | null;
    sentTodayBucket: number;
  };
  automations: {
    total: number;
    active: number;
    totalRuns: number;
    formsCount: number;
    formsActive: number;
    totalSubmissions: number;
  };
  campaigns: LiveCampaignItem[];
  imports: {
    activeJob: null | {
      id: string;
      originalName: string;
      status: string;
      totalRows: number;
      processedRows: number;
      importedCount: number;
      createdAt: string;
    };
    latestImport: null | {
      id: string;
      originalName: string;
      status: string;
      totalRows: number;
      processedRows: number;
      importedCount: number;
      createdAt: string;
    };
  };
  recentEvents: LiveEventItem[];
  recentActivity: LiveActivityItem[];
  sms: {
    campaignCount: number;
    sentToday: number;
    deliveredToday: number;
    failedToday: number;
    queued: number;
    processing: number;
    recentMessages: Array<{ id: string; campaignName: string; maskedPhone: string; status: string; lastError: string | null; updatedAt: string }>;
  };
};

export function utcDayStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function utcHourStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours()));
}

export function computeQuotaRemaining(dailyLimit: number, sentToday: number): number {
  const safeLimit = Math.max(0, Math.floor(Number.isFinite(dailyLimit) ? dailyLimit : 0));
  const safeSent = Math.max(0, Math.floor(Number.isFinite(sentToday) ? sentToday : 0));
  return Math.max(0, safeLimit - safeSent);
}

export function computeCampaignDeliveryProgress(input: {
  status: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  deliveryStatuses?: DeliveryStatusCounts;
}): {
  pendingCount: number;
  inFlightCount: number;
  remainingCount: number;
  progressPct: number;
} {
  const total = Math.max(0, input.totalRecipients || 0);
  const doneFallback = Math.max(0, (input.sentCount || 0) + (input.failedCount || 0) + (input.skippedCount || 0));
  const statuses = input.deliveryStatuses ?? {};
  const rowTotal = Object.values(statuses).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);

  if (input.status === 'COMPLETED' || input.status === 'CANCELLED' || input.status === 'FAILED' || input.status === 'DRAFT') {
    const pct = input.status === 'COMPLETED' && total > 0 ? 100 : (total > 0 ? Math.min(100, Math.round((doneFallback / total) * 100)) : 0);
    return { pendingCount: 0, inFlightCount: 0, remainingCount: 0, progressPct: pct };
  }

  let pendingCount = 0;
  let inFlightCount = 0;
  let remainingCount = 0;

  if (rowTotal > 0) {
    pendingCount = Math.max(0, statuses.PENDING ?? 0);
    inFlightCount = Math.max(0, statuses.SENDING ?? 0);
    remainingCount = pendingCount + inFlightCount;
  } else {
    remainingCount = Math.max(0, total - doneFallback);
    pendingCount = remainingCount;
    inFlightCount = 0;
  }

  const denominator = Math.max(total, doneFallback + remainingCount);
  const processed = Math.max(0, denominator - remainingCount);
  const progressPct = denominator > 0 ? Math.min(100, Math.round((processed / denominator) * 100)) : 0;

  return { pendingCount, inFlightCount, remainingCount, progressPct };
}

export function estimateEtaMinutes(remainingCount: number, sentLast60s: number): number | null {
  if (remainingCount <= 0) return 0;
  if (!Number.isFinite(sentLast60s) || sentLast60s <= 0) return null;
  return Math.max(1, Math.ceil(remainingCount / sentLast60s));
}

export function formatRelativeTimeFr(iso: string, nowMs = Date.now()): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) return 'À l’instant';
  if (diffSec < 60) return `Il y a ${diffSec} s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Il y a ${diffHr} h`;
  const diffDay = Math.floor(diffHr / 24);
  return `Il y a ${diffDay} j`;
}

export function describeCampaignEventFr(type: string): string {
  switch (type) {
    case 'SENT': return 'E-mail envoyé (SMTP)';
    case 'DELIVERED': return 'Livraison confirmée';
    case 'OPEN': return 'Ouverture observée';
    case 'CLICK': return 'Clic suivi';
    case 'BOUNCED': return 'Rebond reçu';
    case 'COMPLAINED': return 'Plainte spam';
    case 'UNSUBSCRIBED': return 'Désinscription';
    case 'FAILED': return 'Échec SMTP';
    default: return type;
  }
}

export function describeActivityActionFr(action: string): string {
  const map: Record<string, string> = {
    'campaign.created': 'Brouillon de campagne créé',
    'campaign.updated': 'Campagne modifiée',
    'campaign.deleted': 'Campagne supprimée',
    'campaign.scheduled': 'Campagne lancée / programmée',
    'campaign.paused': 'Campagne mise en pause',
    'campaign.resumed': 'Campagne reprise',
    'campaign.cancelled': 'Campagne annulée',
    'contact.created': 'Contact ajouté',
    'contact.updated': 'Contact modifié',
    'contact.deleted': 'Contact supprimé',
    'contact.bulk': 'Action groupée contacts',
    'form.created': 'Formulaire RGPD créé',
    'form.updated': 'Formulaire RGPD modifié',
    'form.deleted': 'Formulaire RGPD supprimé',
    'form.submitted': 'Nouvelle inscription RGPD',
    'automation.created': 'Automatisation créée',
    'automation.updated': 'Automatisation modifiée',
    'automation.deleted': 'Automatisation supprimée',
    'automation.executed': 'Automatisation exécutée',
    'smtp-account.created': 'Compte SMTP ajouté',
    'smtp-account.updated': 'Compte SMTP modifié',
    'smtp-account.deleted': 'Compte SMTP supprimé',
    'smtp-account.tested': 'Test SMTP exécuté',
    'webhook.mail': 'Webhook rebond/plainte reçu',
    'import.created': 'Import de contacts démarré',
    'import.completed': 'Import de contacts terminé',
    'admin.password_reset': 'Mot de passe admin réinitialisé',
    'settings.account_updated': 'Compte admin mis à jour',
    'settings.cache_cleared': 'Cache applicatif vidé',
  };
  return map[action] ?? action;
}
