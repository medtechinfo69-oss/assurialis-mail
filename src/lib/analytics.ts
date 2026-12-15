export type AnalyticsContactFilter =
  | 'all'
  | 'opened'
  | 'clicked'
  | 'opened_not_clicked'
  | 'not_opened'
  | 'hot_leads'
  | 'bounced'
  | 'unsubscribed'
  | 'complained';

export type RawDelivery = {
  id: string;
  campaignId: string;
  campaignName: string;
  contactId: string;
  email: string;
  prenom: string;
  nom: string;
  contactStatus: string;
  engagementScore: number;
  status: string;
  sentAt: Date | string | null;
  deliveredAt: Date | string | null;
  firstOpenedAt: Date | string | null;
  lastOpenedAt: Date | string | null;
  openCount: number;
  firstClickedAt: Date | string | null;
  lastClickedAt: Date | string | null;
  clickCount: number;
};

export type RawEvent = {
  id: string;
  campaignId: string;
  deliveryId: string;
  type: 'SENT' | 'DELIVERED' | 'OPEN' | 'CLICK' | 'UNSUBSCRIBED' | 'BOUNCED' | 'COMPLAINED' | 'FAILED';
  url: string | null;
  metadata: Record<string, unknown> | null;
  occurredAt: Date | string;
};

export type AnalyticsKpis = {
  totalRecipients: number;
  sent: number;
  delivered: number;
  deliveryRate: number;
  opensTotal: number;
  uniqueOpens: number;
  humanOpensTotal: number;
  humanUniqueOpens: number;
  machineOpensTotal: number;
  openRate: number;
  humanOpenRate: number;
  clicksTotal: number;
  uniqueClicks: number;
  clickRate: number;
  ctor: number;
  bounced: number;
  bounceRate: number;
  unsubscribed: number;
  unsubscribeRate: number;
  complained: number;
  complaintRate: number;
  failed: number;
};

export type AnalyticsTrends = {
  deliveryRate: number | null;
  openRate: number | null;
  clickRate: number | null;
  ctor: number | null;
  bounceRate: number | null;
  unsubscribeRate: number | null;
  complaintRate: number | null;
};

export type TimeSeriesPoint = {
  bucket: string;
  label: string;
  opens: number;
  humanOpens: number;
  machineOpens: number;
  clicks: number;
};

export type BreakdownEntry = {
  name: string;
  value: number;
  percent: number;
};

export type LinkStat = {
  url: string;
  blockId: string | null;
  clicks: number;
  uniqueClicks: number;
  sharePercent: number;
};

export type HeatmapCell = {
  day: number; // 0 = Lun ... 6 = Dim
  hour: number; // 0..23
  opens: number;
  clicks: number;
  total: number;
};

export type FunnelStep = {
  key: 'sent' | 'delivered' | 'opened' | 'clicked';
  label: string;
  count: number;
  percentOfSent: number;
  conversionFromPrev: number;
};

export type ContactTimelineEvent = {
  type: RawEvent['type'];
  url: string | null;
  occurredAt: string;
  device: string | null;
  emailClient: string | null;
  isMachineOpen: boolean;
  country: string | null;
  city: string | null;
};

export type ContactEngagementRow = {
  deliveryId: string;
  campaignId: string;
  campaignName: string;
  contactId: string;
  email: string;
  fullName: string;
  deliveryStatus: string;
  contactStatus: string;
  engagementScore: number;
  openCount: number;
  humanOpenCount: number;
  machineOpenCount: number;
  clickCount: number;
  firstOpenedAt: string | null;
  lastOpenedAt: string | null;
  firstClickedAt: string | null;
  lastClickedAt: string | null;
  events: ContactTimelineEvent[];
};

export const DAY_LABELS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'] as const;

export const COUNTRY_NAMES_FR: Record<string, string> = {
  FR: 'France',
  TN: 'Tunisie',
  BE: 'Belgique',
  CH: 'Suisse',
  CA: 'Canada',
  LU: 'Luxembourg',
  MA: 'Maroc',
  DZ: 'Algérie',
  DE: 'Allemagne',
  GB: 'Royaume-Uni',
  ES: 'Espagne',
  IT: 'Italie',
  US: 'États-Unis',
  NL: 'Pays-Bas',
  PT: 'Portugal',
};

export function safeRate(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function roundDelta(current: number, previous: number): number {
  return Math.round((current - previous) * 10) / 10;
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function metaString(meta: Record<string, unknown> | null | undefined, key: string): string | null {
  const val = meta?.[key];
  return typeof val === 'string' && val.trim() ? val.trim() : null;
}

function metaBool(meta: Record<string, unknown> | null | undefined, key: string): boolean {
  return meta?.[key] === true;
}

export function computeKpis(
  deliveries: RawDelivery[],
  events: RawEvent[],
  excludeMachineOpens = false,
): AnalyticsKpis {
  const totalRecipients = deliveries.length;
  const sentDeliveries = deliveries.filter((d) => ['SENT', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED'].includes(d.status) && d.sentAt !== null);
  const sent = sentDeliveries.length || deliveries.filter((d) => ['SENT', 'BOUNCED', 'COMPLAINED'].includes(d.status)).length;
  const bounced = deliveries.filter((d) => d.status === 'BOUNCED').length;
  const complained = deliveries.filter((d) => d.status === 'COMPLAINED').length;
  const unsubscribed = deliveries.filter((d) => d.status === 'UNSUBSCRIBED').length;
  const failed = deliveries.filter((d) => d.status === 'FAILED').length;

  const explicitDelivered = deliveries.filter((d) => d.deliveredAt !== null).length;
  const delivered = explicitDelivered > 0 ? explicitDelivered : Math.max(0, sent - bounced);

  const openEvents = events.filter((e) => e.type === 'OPEN');
  const humanOpenEvents = openEvents.filter((e) => !metaBool(e.metadata, 'isMachineOpen'));
  const machineOpenEvents = openEvents.filter((e) => metaBool(e.metadata, 'isMachineOpen'));

  const humanOpenDeliveryIds = new Set(humanOpenEvents.map((e) => e.deliveryId));
  const anyOpenEventDeliveryIds = new Set(openEvents.map((e) => e.deliveryId));

  // Fallback to delivery aggregate counters when historical rows predate per-event logging.
  const deliveriesWithOpens = deliveries.filter((d) => d.openCount > 0 || d.firstOpenedAt !== null);
  let opensTotal = openEvents.length;
  let uniqueOpens = anyOpenEventDeliveryIds.size;
  if (deliveriesWithOpens.length > 0 && openEvents.length < deliveriesWithOpens.length) {
    opensTotal = deliveriesWithOpens.reduce((sum, d) => sum + Math.max(d.openCount, d.firstOpenedAt ? 1 : 0), 0);
    uniqueOpens = deliveriesWithOpens.length;
  }

  const machineOpensTotal = machineOpenEvents.length;
  const humanOpensTotal = Math.max(0, opensTotal - machineOpensTotal);
  const humanUniqueOpens = humanOpenEvents.length > 0
    ? humanOpenDeliveryIds.size
    : (machineOpensTotal > 0 ? 0 : uniqueOpens);

  const clickEvents = events.filter((e) => e.type === 'CLICK');
  const deliveriesWithClicks = deliveries.filter((d) => d.clickCount > 0 || d.firstClickedAt !== null);
  let clicksTotal = clickEvents.length;
  let uniqueClicks = new Set(clickEvents.map((e) => e.deliveryId)).size;
  if (deliveriesWithClicks.length > 0 && clickEvents.length < deliveriesWithClicks.length) {
    clicksTotal = deliveriesWithClicks.reduce((sum, d) => sum + Math.max(d.clickCount, d.firstClickedAt ? 1 : 0), 0);
    uniqueClicks = deliveriesWithClicks.length;
  }

  const effectiveUniqueOpens = excludeMachineOpens ? humanUniqueOpens : uniqueOpens;
  const denominator = delivered > 0 ? delivered : sent;

  return {
    totalRecipients,
    sent,
    delivered,
    deliveryRate: safeRate(delivered, sent),
    opensTotal: excludeMachineOpens ? humanOpensTotal : opensTotal,
    uniqueOpens: effectiveUniqueOpens,
    humanOpensTotal,
    humanUniqueOpens,
    machineOpensTotal,
    openRate: safeRate(effectiveUniqueOpens, denominator),
    humanOpenRate: safeRate(humanUniqueOpens, denominator),
    clicksTotal,
    uniqueClicks,
    clickRate: safeRate(uniqueClicks, denominator),
    ctor: safeRate(uniqueClicks, effectiveUniqueOpens),
    bounced,
    bounceRate: safeRate(bounced, sent),
    unsubscribed,
    unsubscribeRate: safeRate(unsubscribed, denominator),
    complained,
    complaintRate: safeRate(complained, denominator),
    failed,
  };
}

export function computeTrends(current: AnalyticsKpis, previous: AnalyticsKpis | null): AnalyticsTrends {
  if (!previous || previous.sent === 0) {
    return {
      deliveryRate: null,
      openRate: null,
      clickRate: null,
      ctor: null,
      bounceRate: null,
      unsubscribeRate: null,
      complaintRate: null,
    };
  }
  return {
    deliveryRate: roundDelta(current.deliveryRate, previous.deliveryRate),
    openRate: roundDelta(current.openRate, previous.openRate),
    clickRate: roundDelta(current.clickRate, previous.clickRate),
    ctor: roundDelta(current.ctor, previous.ctor),
    bounceRate: roundDelta(current.bounceRate, previous.bounceRate),
    unsubscribeRate: roundDelta(current.unsubscribeRate, previous.unsubscribeRate),
    complaintRate: roundDelta(current.complaintRate, previous.complaintRate),
  };
}

export function buildFunnel(kpis: AnalyticsKpis): FunnelStep[] {
  const sent = kpis.sent;
  const delivered = Math.min(kpis.delivered, sent || kpis.delivered);
  const opened = Math.min(kpis.uniqueOpens, delivered || kpis.uniqueOpens);
  const clicked = Math.min(kpis.uniqueClicks, opened || kpis.uniqueClicks);
  return [
    { key: 'sent', label: 'Envoyés (acceptés SMTP)', count: sent, percentOfSent: sent > 0 ? 100 : 0, conversionFromPrev: 100 },
    { key: 'delivered', label: 'Livrés', count: delivered, percentOfSent: safeRate(delivered, sent), conversionFromPrev: safeRate(delivered, sent) },
    { key: 'opened', label: 'Ouverts (uniques)', count: opened, percentOfSent: safeRate(opened, sent), conversionFromPrev: safeRate(opened, delivered) },
    { key: 'clicked', label: 'Cliqués (uniques)', count: clicked, percentOfSent: safeRate(clicked, sent), conversionFromPrev: safeRate(clicked, opened) },
  ];
}

export function buildTimeSeries(events: RawEvent[], excludeMachineOpens = false): TimeSeriesPoint[] {
  const relevant = events.filter((e) => e.type === 'OPEN' || e.type === 'CLICK');
  if (!relevant.length) return [];
  const timestamps = relevant.map((e) => toDate(e.occurredAt)?.getTime() ?? 0).filter((t) => t > 0);
  if (!timestamps.length) return [];
  const minTs = Math.min(...timestamps);
  const maxTs = Math.max(...timestamps);
  const hourly = maxTs - minTs <= 48 * 60 * 60 * 1000;

  const map = new Map<string, TimeSeriesPoint>();
  for (const event of relevant) {
    const dt = toDate(event.occurredAt);
    if (!dt) continue;
    const isMachine = event.type === 'OPEN' && metaBool(event.metadata, 'isMachineOpen');
    if (excludeMachineOpens && isMachine) continue;

    const bucketDate = hourly
      ? new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), dt.getUTCHours()))
      : new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
    const key = bucketDate.toISOString();
    const label = hourly
      ? new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(bucketDate)
      : new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(bucketDate);

    const point = map.get(key) ?? { bucket: key, label, opens: 0, humanOpens: 0, machineOpens: 0, clicks: 0 };
    if (event.type === 'OPEN') {
      point.opens += 1;
      if (isMachine) point.machineOpens += 1;
      else point.humanOpens += 1;
    } else {
      point.clicks += 1;
    }
    map.set(key, point);
  }
  return Array.from(map.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));
}

export function buildHeatmap(events: RawEvent[], excludeMachineOpens = false): HeatmapCell[] {
  const cells: HeatmapCell[] = [];
  for (let day = 0; day < 7; day += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      cells.push({ day, hour, opens: 0, clicks: 0, total: 0 });
    }
  }
  for (const event of events) {
    if (event.type !== 'OPEN' && event.type !== 'CLICK') continue;
    if (excludeMachineOpens && event.type === 'OPEN' && metaBool(event.metadata, 'isMachineOpen')) continue;
    const dt = toDate(event.occurredAt);
    if (!dt) continue;
    const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat -> 0=Mon..6=Sun
    const day = jsDay === 0 ? 6 : jsDay - 1;
    const hour = dt.getUTCHours();
    const cell = cells[day * 24 + hour];
    if (!cell) continue;
    if (event.type === 'OPEN') cell.opens += 1;
    else cell.clicks += 1;
    cell.total += 1;
  }
  return cells;
}

function buildBreakdown(values: string[], limit = 6): BreakdownEntry[] {
  const counts = new Map<string, number>();
  for (const raw of values) {
    const label = raw.trim() || 'Inconnu';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  const total = values.length;
  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, limit);
  const rest = sorted.slice(limit).reduce((sum, [, count]) => sum + count, 0);
  if (rest > 0) top.push(['Autres', rest]);
  return top.map(([name, value]) => ({ name, value, percent: safeRate(value, total) }));
}

export function buildBreakdowns(events: RawEvent[], excludeMachineOpens = false) {
  const engagement = events.filter((e) => {
    if (e.type !== 'OPEN' && e.type !== 'CLICK') return false;
    if (excludeMachineOpens && e.type === 'OPEN' && metaBool(e.metadata, 'isMachineOpen')) return false;
    return true;
  });
  const devices = buildBreakdown(engagement.map((e) => metaString(e.metadata, 'device') ?? 'Inconnu'), 5);
  const clients = buildBreakdown(engagement.map((e) => metaString(e.metadata, 'emailClient') ?? 'Inconnu'), 6);
  const countries = buildBreakdown(
    engagement
      .map((e) => metaString(e.metadata, 'country'))
      .filter((code): code is string => Boolean(code))
      .map((code) => COUNTRY_NAMES_FR[code] ? `${COUNTRY_NAMES_FR[code]} (${code})` : code),
    8,
  );
  const cities = buildBreakdown(
    engagement
      .map((e) => {
        const city = metaString(e.metadata, 'city');
        const country = metaString(e.metadata, 'country');
        if (!city) return null;
        return country ? `${city}, ${country}` : city;
      })
      .filter((v): v is string => Boolean(v)),
    8,
  );
  return { devices, clients, countries, cities };
}

export function buildTopLinks(events: RawEvent[]): LinkStat[] {
  const clickEvents = events.filter((e) => e.type === 'CLICK' && e.url);
  const totalClicks = clickEvents.length;
  const byUrl = new Map<string, { clicks: number; deliveries: Set<string>; blockId: string | null }>();
  for (const event of clickEvents) {
    const url = event.url!;
    const current = byUrl.get(url) ?? { clicks: 0, deliveries: new Set<string>(), blockId: metaString(event.metadata, 'blockId') };
    current.clicks += 1;
    current.deliveries.add(event.deliveryId);
    if (!current.blockId) current.blockId = metaString(event.metadata, 'blockId');
    byUrl.set(url, current);
  }
  return Array.from(byUrl.entries())
    .map(([url, data]) => ({
      url,
      blockId: data.blockId,
      clicks: data.clicks,
      uniqueClicks: data.deliveries.size,
      sharePercent: safeRate(data.clicks, totalClicks),
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 12);
}

export function buildContactEngagementRows(
  deliveries: RawDelivery[],
  events: RawEvent[],
): ContactEngagementRow[] {
  const eventsByDelivery = new Map<string, RawEvent[]>();
  for (const event of events) {
    const list = eventsByDelivery.get(event.deliveryId) ?? [];
    list.push(event);
    eventsByDelivery.set(event.deliveryId, list);
  }

  return deliveries.map((delivery) => {
    const dEvents = (eventsByDelivery.get(delivery.id) ?? []).sort(
      (a, b) => (toDate(b.occurredAt)?.getTime() ?? 0) - (toDate(a.occurredAt)?.getTime() ?? 0),
    );
    const machineOpenCount = dEvents.filter((e) => e.type === 'OPEN' && metaBool(e.metadata, 'isMachineOpen')).length;
    const openEventsCount = dEvents.filter((e) => e.type === 'OPEN').length;
    const totalOpens = Math.max(delivery.openCount, openEventsCount);
    const humanOpenCount = Math.max(0, totalOpens - machineOpenCount);
    const fullName = [delivery.prenom, delivery.nom].filter(Boolean).join(' ').trim() || delivery.email;
    return {
      deliveryId: delivery.id,
      campaignId: delivery.campaignId,
      campaignName: delivery.campaignName,
      contactId: delivery.contactId,
      email: delivery.email,
      fullName,
      deliveryStatus: delivery.status,
      contactStatus: delivery.contactStatus,
      engagementScore: delivery.engagementScore,
      openCount: totalOpens,
      humanOpenCount,
      machineOpenCount,
      clickCount: Math.max(delivery.clickCount, dEvents.filter((e) => e.type === 'CLICK').length),
      firstOpenedAt: toDate(delivery.firstOpenedAt)?.toISOString() ?? null,
      lastOpenedAt: toDate(delivery.lastOpenedAt)?.toISOString() ?? null,
      firstClickedAt: toDate(delivery.firstClickedAt)?.toISOString() ?? null,
      lastClickedAt: toDate(delivery.lastClickedAt)?.toISOString() ?? null,
      events: dEvents.slice(0, 20).map((e) => ({
        type: e.type,
        url: e.url,
        occurredAt: toDate(e.occurredAt)?.toISOString() ?? new Date(0).toISOString(),
        device: metaString(e.metadata, 'device'),
        emailClient: metaString(e.metadata, 'emailClient'),
        isMachineOpen: metaBool(e.metadata, 'isMachineOpen'),
        country: metaString(e.metadata, 'country'),
        city: metaString(e.metadata, 'city'),
      })),
    };
  });
}

export function filterContactRows(
  rows: ContactEngagementRow[],
  filter: AnalyticsContactFilter,
  query = '',
  excludeMachineOpens = false,
): ContactEngagementRow[] {
  const needle = query.trim().toLocaleLowerCase('fr');
  return rows.filter((row) => {
    const opens = excludeMachineOpens ? row.humanOpenCount : row.openCount;
    let matchesFilter = true;
    switch (filter) {
      case 'opened':
        matchesFilter = opens > 0;
        break;
      case 'clicked':
        matchesFilter = row.clickCount > 0;
        break;
      case 'opened_not_clicked':
        matchesFilter = opens > 0 && row.clickCount === 0;
        break;
      case 'not_opened':
        matchesFilter = opens === 0 && ['SENT', 'BOUNCED', 'COMPLAINED'].includes(row.deliveryStatus);
        break;
      case 'hot_leads':
        matchesFilter = row.clickCount >= 2 || row.engagementScore >= 70;
        break;
      case 'bounced':
        matchesFilter = row.deliveryStatus === 'BOUNCED';
        break;
      case 'unsubscribed':
        matchesFilter = row.deliveryStatus === 'UNSUBSCRIBED' || row.contactStatus === 'UNSUBSCRIBED';
        break;
      case 'complained':
        matchesFilter = row.deliveryStatus === 'COMPLAINED' || row.contactStatus === 'COMPLAINED';
        break;
      default:
        matchesFilter = true;
    }
    if (!matchesFilter) return false;
    if (!needle) return true;
    return (
      row.email.toLocaleLowerCase('fr').includes(needle) ||
      row.fullName.toLocaleLowerCase('fr').includes(needle) ||
      row.campaignName.toLocaleLowerCase('fr').includes(needle)
    );
  });
}
