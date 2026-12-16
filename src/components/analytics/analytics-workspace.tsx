'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLive } from '@/components/live/live-provider';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Flame,
  Globe2,
  LoaderCircle,
  MailCheck,
  MapPin,
  MousePointerClick,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DAY_LABELS_FR,
  type AnalyticsContactFilter,
  type AnalyticsKpis,
  type AnalyticsTrends,
  type BreakdownEntry,
  type ContactEngagementRow,
  type FunnelStep,
  type HeatmapCell,
  type LinkStat,
  type TimeSeriesPoint,
} from '@/lib/analytics';
import type { EmailTemplateBlock } from '@/lib/email/templates';

type CampaignOption = {
  id: string;
  name: string;
  subject: string | null;
  status: string;
  totalRecipients: number;
  sentCount: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
};

type AnalyticsPayload = {
  campaigns: CampaignOption[];
  selectedCampaign: null | {
    id: string;
    name: string;
    subject: string | null;
    preheader: string | null;
    status: string;
    startedAt: string | null;
    completedAt: string | null;
    blocks: EmailTemplateBlock[];
  };
  comparisonLabel: string | null;
  excludeMachineOpens: boolean;
  kpis: AnalyticsKpis;
  trends: AnalyticsTrends;
  funnel: FunnelStep[];
  timeSeries: TimeSeriesPoint[];
  heatmap: HeatmapCell[];
  breakdowns: {
    devices: BreakdownEntry[];
    clients: BreakdownEntry[];
    countries: BreakdownEntry[];
    cities: BreakdownEntry[];
  };
  topLinks: LinkStat[];
  clickByBlock: Record<string, { clicks: number; uniqueClicks: number; url: string | null }>;
  filterCounts: Record<AnalyticsContactFilter, number>;
  contacts: ContactEngagementRow[];
  pagination: { page: number; pageSize: number; total: number; pages: number };
  truncated: boolean;
};

const CHART_COLORS = ['#0B2A5B', '#0FA3B1', '#2B6CA3', '#36C5C7', '#6E85A3', '#96B0C6', '#D4A03E'];

const FILTER_OPTIONS: Array<{ key: AnalyticsContactFilter; label: string }> = [
  { key: 'all', label: 'Tous' },
  { key: 'opened_not_clicked', label: 'Ouverts sans clic' },
  { key: 'clicked', label: 'Cliqués' },
  { key: 'opened', label: 'Ouverts' },
  { key: 'not_opened', label: 'Non ouverts' },
  { key: 'hot_leads', label: 'Leads chauds' },
  { key: 'bounced', label: 'Rebonds' },
  { key: 'unsubscribed', label: 'Désinscrits' },
  { key: 'complained', label: 'Plaintes' },
];

const DELIVERY_STATUS_FR: Record<string, string> = {
  PENDING: 'En attente',
  SENDING: 'En cours',
  SENT: 'Accepté SMTP',
  FAILED: 'Échec',
  SKIPPED: 'Exclu',
  BOUNCED: 'Rebond',
  COMPLAINED: 'Plainte',
  UNSUBSCRIBED: 'Désinscrit',
  CANCELLED: 'Annulé',
};

const EVENT_LABELS_FR: Record<string, string> = {
  SENT: 'Accepté par SMTP',
  DELIVERED: 'Livraison confirmée',
  OPEN: 'Ouverture observée',
  CLICK: 'Clic sur lien',
  UNSUBSCRIBED: 'Désinscription',
  BOUNCED: 'Rebond reçu',
  COMPLAINED: 'Plainte spam',
  FAILED: 'Échec SMTP',
};

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function truncateUrl(url: string, max = 44) {
  try {
    const parsed = new URL(url);
    const short = `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
    return short.length > max ? `${short.slice(0, max - 1)}…` : short;
  } catch {
    return url.length > max ? `${url.slice(0, max - 1)}…` : url;
  }
}

function heatColor(ratio: number) {
  if (ratio <= 0) return '#f2f5f9';
  if (ratio < 0.25) return '#d5f1f2';
  if (ratio < 0.5) return '#8dd7da';
  if (ratio < 0.75) return '#2ca8b3';
  return '#0B2A5B';
}

export function AnalyticsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCampaignId = searchParams.get('campaignId') ?? '';
  const { live } = useLive();
  const prevLiveSigRef = useRef<string | null>(null);

  const [campaignId, setCampaignId] = useState(initialCampaignId);
  const [days, setDays] = useState('90');
  const [excludeMachineOpens, setExcludeMachineOpens] = useState(false);
  const [filter, setFilter] = useState<AnalyticsContactFilter>('all');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedDelivery, setExpandedDelivery] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadAnalytics = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const qs = new URLSearchParams();
      if (campaignId) qs.set('campaignId', campaignId);
      else qs.set('days', days);
      if (excludeMachineOpens) qs.set('excludeMachineOpens', 'true');
      qs.set('filter', filter);
      if (debouncedQuery.trim()) qs.set('q', debouncedQuery.trim());
      qs.set('page', String(page));
      qs.set('pageSize', '20');
      const response = await fetch(`/api/analytics?${qs.toString()}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Impossible de charger les analyses.');
      setData(payload as AnalyticsPayload);
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Erreur lors du chargement des analyses.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [campaignId, days, excludeMachineOpens, filter, debouncedQuery, page]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const liveSig = live
    ? `${live.totals.sentAll}|${live.totals.opensAll}|${live.totals.clicksAll}|${live.sendingQueue.remainingActive}|${live.recentEvents[0]?.id ?? ''}`
    : '';
  useEffect(() => {
    if (!liveSig) return;
    if (prevLiveSigRef.current === null) {
      prevLiveSigRef.current = liveSig;
      return;
    }
    if (prevLiveSigRef.current !== liveSig) {
      prevLiveSigRef.current = liveSig;
      void loadAnalytics(true);
    }
  }, [liveSig, loadAnalytics]);

  function handleCampaignChange(nextId: string) {
    setCampaignId(nextId);
    setPage(1);
    setExpandedDelivery(null);
    const url = nextId ? `/analytics?campaignId=${encodeURIComponent(nextId)}` : '/analytics';
    router.replace(url, { scroll: false });
  }

  function handleExport(format: 'xlsx' | 'csv') {
    const qs = new URLSearchParams();
    if (campaignId) qs.set('campaignId', campaignId);
    if (excludeMachineOpens) qs.set('excludeMachineOpens', 'true');
    qs.set('format', format);
    window.location.href = `/api/analytics/export?${qs.toString()}`;
    setExportOpen(false);
    toast.success(`Export ${format.toUpperCase()} lancé.`);
  }

  const maxHeat = useMemo(() => {
    if (!data?.heatmap.length) return 0;
    return Math.max(...data.heatmap.map((cell) => cell.total));
  }, [data]);

  const bestWindow = useMemo(() => {
    if (!data?.heatmap.length || maxHeat === 0) return null;
    const top = [...data.heatmap].sort((a, b) => b.total - a.total)[0];
    if (!top || top.total === 0) return null;
    return `${DAY_LABELS_FR[top.day]} à ${String(top.hour).padStart(2, '0')}h UTC (${top.total} interaction${top.total > 1 ? 's' : ''})`;
  }, [data, maxHeat]);

  const linkChartData = useMemo(() => {
    return (data?.topLinks ?? []).slice(0, 7).map((link) => ({
      name: truncateUrl(link.url, 34),
      fullUrl: link.url,
      clicks: link.clicks,
      uniqueClicks: link.uniqueClicks,
    }));
  }, [data]);

  const hasData = (data?.kpis.totalRecipients ?? 0) > 0 || (data?.kpis.sent ?? 0) > 0;

  return (
    <motion.div
      className="page-wrap analytics-page"
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <div className="page-heading analytics-heading">
        <div>
          <div className="eyebrow text-teal"><span className="eyebrow-dot" /> ANALYSES & RAPPORTS</div>
          <h1>Vos résultats, en un coup d’œil.</h1>
          <p>
            {data?.selectedCampaign
              ? `Campagne « ${data.selectedCampaign.name} »${data.comparisonLabel ? ` · comparaison ${data.comparisonLabel}` : ''}`
              : `Vue consolidée de vos campagnes Assurialis${data?.comparisonLabel ? ` · ${data.comparisonLabel}` : ''}.`}
          </p>
        </div>
        <div className="heading-actions no-print">
          <button type="button" className="button-secondary" onClick={() => void loadAnalytics()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'campaign-spin' : ''} /> Actualiser
          </button>
          <button type="button" className="button-secondary" onClick={() => window.print()}>
            <Printer size={15} /> PDF
          </button>
          <div className="export-menu-wrap">
            <button type="button" className="button-primary" onClick={() => setExportOpen((v) => !v)}>
              <Download size={15} /> Exporter <ChevronDown size={14} />
            </button>
            {exportOpen && (
              <div className="dropdown-menu export-dropdown">
                <div className="dropdown-title">Exporter le rapport</div>
                <button type="button" onClick={() => handleExport('xlsx')}>
                  <span className="export-format-icon export-xlsx">XLSX</span>
                  <span><strong>Excel multi-onglets</strong><small>Synthèse, liens & contacts</small></span>
                </button>
                <button type="button" onClick={() => handleExport('csv')}>
                  <span className="export-format-icon">CSV</span>
                  <span><strong>CSV UTF-8</strong><small>Compatible Excel & BI</small></span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Filters bar */}
      <div className="analytics-toolbar card-surface no-print">
        <div className="analytics-toolbar-field">
          <label htmlFor="analytics-campaign-select">Périmètre</label>
          <div className="campaign-select-wrap">
            <select
              id="analytics-campaign-select"
              value={campaignId}
              onChange={(e) => handleCampaignChange(e.target.value)}
            >
              <option value="">Toutes les campagnes</option>
              {(data?.campaigns ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.sentCount.toLocaleString('fr-FR')} envoyés)
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
        </div>

        {!campaignId && (
          <div className="analytics-toolbar-field">
            <label htmlFor="analytics-period-select">Période</label>
            <div className="campaign-select-wrap">
              <select
                id="analytics-period-select"
                value={days}
                onChange={(e) => { setDays(e.target.value); setPage(1); }}
              >
                <option value="30">30 derniers jours</option>
                <option value="90">90 derniers jours</option>
                <option value="365">12 derniers mois</option>
                <option value="all">Tout l’historique</option>
              </select>
              <ChevronDown size={14} />
            </div>
          </div>
        )}

        <label className="analytics-mpp-toggle" title="Apple Mail Privacy Protection et certains scanners préchargent le pixel d’ouverture automatiquement.">
          <input
            type="checkbox"
            checked={excludeMachineOpens}
            onChange={(e) => { setExcludeMachineOpens(e.target.checked); setPage(1); }}
          />
          <span className="toggle-track" />
          <Bot size={14} />
          <span>Exclure les ouvertures auto (Apple MPP)</span>
        </label>
      </div>

      {error && (
        <div className="campaign-error-banner">
          <AlertTriangle size={15} />
          <span>{error}</span>
          <button type="button" onClick={() => void loadAnalytics()}>Réessayer</button>
        </div>
      )}

      {data && data.kpis.machineOpensTotal > 0 && (
        <div className="analytics-mpp-banner">
          <Bot size={15} />
          <span>
            <strong>{data.kpis.machineOpensTotal.toLocaleString('fr-FR')}</strong> ouverture{data.kpis.machineOpensTotal > 1 ? 's' : ''} automatique{data.kpis.machineOpensTotal > 1 ? 's' : ''} (Apple Mail Privacy Protection / scanners) détectée{data.kpis.machineOpensTotal > 1 ? 's' : ''}.
            {excludeMachineOpens ? ' Elles sont actuellement exclues des graphiques et taux.' : ' Activez le filtre ci-dessus pour isoler les ouvertures humaines.'}
          </span>
        </div>
      )}

      {data?.truncated && (
        <div className="analytics-mpp-banner">
          <AlertTriangle size={15} />
          <span>L’analyse porte sur les 10 000 derniers envois et 30 000 derniers événements. Filtrez par campagne pour une vue exhaustive.</span>
        </div>
      )}

      {/* KPI cards */}
      <section className="analytics-kpi-grid">
        <KpiCard icon={Send} label="Envoyés (SMTP)" value={data ? data.kpis.sent.toLocaleString('fr-FR') : '—'} sub={data ? `${data.kpis.totalRecipients.toLocaleString('fr-FR')} destinataires` : ''} trend={null} tint="navy" loading={loading && !data} />
        <KpiCard icon={MailCheck} label="Livrés" value={data ? `${data.kpis.deliveryRate.toLocaleString('fr-FR')} %` : '—'} sub={data ? `${data.kpis.delivered.toLocaleString('fr-FR')} messages` : ''} trend={data?.trends.deliveryRate ?? null} tint="teal" loading={loading && !data} />
        <KpiCard icon={Eye} label={excludeMachineOpens ? 'Ouvertures humaines' : 'Taux d’ouverture'} value={data ? `${data.kpis.openRate.toLocaleString('fr-FR')} %` : '—'} sub={data ? `${data.kpis.uniqueOpens.toLocaleString('fr-FR')} uniq. · ${data.kpis.opensTotal.toLocaleString('fr-FR')} tot.` : ''} trend={data?.trends.openRate ?? null} tint="teal" loading={loading && !data} />
        <KpiCard icon={MousePointerClick} label="Taux de clic" value={data ? `${data.kpis.clickRate.toLocaleString('fr-FR')} %` : '—'} sub={data ? `${data.kpis.uniqueClicks.toLocaleString('fr-FR')} uniq. · ${data.kpis.clicksTotal.toLocaleString('fr-FR')} tot.` : ''} trend={data?.trends.clickRate ?? null} tint="navy" loading={loading && !data} />
        <KpiCard icon={Activity} label="CTOR (clic/ouverture)" value={data ? `${data.kpis.ctor.toLocaleString('fr-FR')} %` : '—'} sub="Réactivité des ouvreurs" trend={data?.trends.ctor ?? null} tint="gold" loading={loading && !data} />
        <KpiCard icon={AlertTriangle} label="Taux de rebond" value={data ? `${data.kpis.bounceRate.toLocaleString('fr-FR')} %` : '—'} sub={data ? `${data.kpis.bounced.toLocaleString('fr-FR')} rebond${data.kpis.bounced > 1 ? 's' : ''}` : ''} trend={data?.trends.bounceRate ?? null} inverseTrend tint="amber" loading={loading && !data} />
        <KpiCard icon={UserMinus} label="Désinscriptions" value={data ? `${data.kpis.unsubscribeRate.toLocaleString('fr-FR')} %` : '—'} sub={data ? `${data.kpis.unsubscribed.toLocaleString('fr-FR')} contact${data.kpis.unsubscribed > 1 ? 's' : ''}` : ''} trend={data?.trends.unsubscribeRate ?? null} inverseTrend tint="slate" loading={loading && !data} />
        <KpiCard icon={ShieldAlert} label="Plaintes spam" value={data ? `${data.kpis.complaintRate.toLocaleString('fr-FR')} %` : '—'} sub={data ? `${data.kpis.complained.toLocaleString('fr-FR')} plainte${data.kpis.complained > 1 ? 's' : ''}` : ''} trend={data?.trends.complaintRate ?? null} inverseTrend tint="rose" loading={loading && !data} />
      </section>

      {!loading && data && !hasData ? (
        <section className="card-surface analytics-empty">
          <div className="analytics-empty-icon"><BarChart3 size={28} /></div>
          <h2>Aucune donnée d’envoi pour ce périmètre</h2>
          <p>
            Dès qu’une première campagne sera envoyée via SMTP, vos graphiques d’ouvertures, de clics, la carte de chaleur horaire, les appareils et la chronologie par contact apparaîtront automatiquement ici.
          </p>
          <div className="empty-actions">
            <Link href="/campaigns" className="button-primary"><Send size={14} /> Préparer une campagne</Link>
            <Link href="/settings" className="button-secondary">Comptes d’envoi</Link>
          </div>
        </section>
      ) : null}

      {data && hasData && (
        <>
          {/* Time Series + Funnel */}
          <section className="analytics-grid-2">
            <article className="card-surface analytics-panel">
              <div className="analytics-panel-head">
                <div>
                  <span className="eyebrow text-teal">DYNAMIQUE</span>
                  <h2>Ouvertures & clics dans le temps</h2>
                </div>
                <Activity size={17} />
              </div>
              {data.timeSeries.length ? (
                <div className="analytics-chart-box">
                  <ResponsiveContainer width="100%" height={265}>
                    <AreaChart data={data.timeSeries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gradOpens" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0FA3B1" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#0FA3B1" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="gradClicks" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0B2A5B" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#0B2A5B" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#edf1f6" />
                      <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#334a63' }} tickLine={false} axisLine={{ stroke: '#cbd9e6' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#334a63' }} tickLine={false} axisLine={false} />
                      <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e4ebf2', fontSize: 12, boxShadow: '0 10px 25px rgba(11,42,91,.09)' }} />
                      <Area type="monotone" dataKey={excludeMachineOpens ? 'humanOpens' : 'opens'} name="Ouvertures" stroke="#0FA3B1" strokeWidth={2.2} fillOpacity={1} fill="url(#gradOpens)" />
                      <Area type="monotone" dataKey="clicks" name="Clics" stroke="#0B2A5B" strokeWidth={2.2} fillOpacity={1} fill="url(#gradClicks)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="analytics-panel-empty"><Clock3 size={18} /> Aucune ouverture ou clic daté pour cette période.</div>
              )}
            </article>

            <article className="card-surface analytics-panel">
              <div className="analytics-panel-head">
                <div>
                  <span className="eyebrow text-teal">CONVERSION</span>
                  <h2>Entonnoir d’engagement</h2>
                </div>
                <Users size={17} />
              </div>
              <div className="analytics-funnel">
                {data.funnel.map((step, idx) => (
                  <div className="funnel-row" key={step.key}>
                    <div className="funnel-label-line">
                      <strong>{step.label}</strong>
                      <span>
                        <b>{step.count.toLocaleString('fr-FR')}</b>
                        <small>{step.percentOfSent.toLocaleString('fr-FR')} %</small>
                      </span>
                    </div>
                    <div className="funnel-track">
                      <motion.span
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.max(step.percentOfSent, step.count > 0 ? 3 : 0)}%` }}
                        transition={{ duration: 0.45, delay: idx * 0.08 }}
                        style={{ background: CHART_COLORS[idx] ?? '#0FA3B1' }}
                      />
                    </div>
                    {idx > 0 && (
                      <small className="funnel-conv">{step.conversionFromPrev.toLocaleString('fr-FR')} % de l’étape précédente</small>
                    )}
                  </div>
                ))}
              </div>
            </article>
          </section>

          {/* Heatmap */}
          <article className="card-surface analytics-panel">
            <div className="analytics-panel-head">
              <div>
                <span className="eyebrow text-teal">TIMING OPTIMAL (UTC)</span>
                <h2>Meilleures heures et jours d’engagement</h2>
                <p>{bestWindow ? `Pic observé : ${bestWindow}.` : 'La carte s’enrichira au fil des ouvertures et des clics.'}</p>
              </div>
              <div className="heatmap-legend">
                <span>Moins</span>
                {[0, 0.2, 0.45, 0.7, 1].map((level) => (
                  <i key={level} style={{ background: heatColor(level) }} />
                ))}
                <span>Plus</span>
              </div>
            </div>
            <div className="analytics-heatmap-scroll">
              <div className="analytics-heatmap">
                <div className="heatmap-corner" />
                {Array.from({ length: 24 }, (_, hour) => (
                  <div key={`h-${hour}`} className="heatmap-hour">{hour % 2 === 0 ? `${String(hour).padStart(2, '0')}h` : ''}</div>
                ))}
                {DAY_LABELS_FR.map((dayLabel, dayIdx) => (
                  <div key={dayLabel} className="heatmap-row-group">
                    <div className="heatmap-day">{dayLabel}</div>
                    {Array.from({ length: 24 }, (_, hour) => {
                      const cell = data.heatmap[dayIdx * 24 + hour];
                      const ratio = maxHeat > 0 && cell ? cell.total / maxHeat : 0;
                      return (
                        <div
                          key={`${dayIdx}-${hour}`}
                          className="heatmap-cell"
                          style={{ background: heatColor(ratio) }}
                          title={`${dayLabel} ${String(hour).padStart(2, '0')}h UTC : ${cell?.opens ?? 0} ouverture(s), ${cell?.clicks ?? 0} clic(s)`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </article>

          {/* Devices + Clients */}
          <section className="analytics-grid-2">
            <DonutPanel title="Appareils" eyebrow="LECTURE" entries={data.breakdowns.devices} emptyText="Aucun appareil enregistré." />
            <DonutPanel title="Clients mail & proxys" eyebrow="ENVIRONNEMENT" entries={data.breakdowns.clients} emptyText="Aucun client mail enregistré." />
          </section>

          {/* Top Links + Geo */}
          <section className="analytics-grid-2">
            <article className="card-surface analytics-panel">
              <div className="analytics-panel-head">
                <div>
                  <span className="eyebrow text-teal">PERFORMANCES CTA</span>
                  <h2>Liens les plus cliqués</h2>
                </div>
                <MousePointerClick size={17} />
              </div>
              {linkChartData.length ? (
                <>
                  <div className="analytics-chart-box">
                    <ResponsiveContainer width="100%" height={Math.max(180, linkChartData.length * 42)}>
                      <BarChart data={linkChartData} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#edf1f6" horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: '#334a63' }} />
                        <YAxis type="category" dataKey="name" width={165} tick={{ fontSize: 12, fill: '#1e3552' }} />
                        <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e4ebf2', fontSize: 12 }} />
                        <Bar dataKey="clicks" name="Clics totaux" fill="#0B2A5B" radius={[0, 6, 6, 0]} />
                        <Bar dataKey="uniqueClicks" name="Clics uniques" fill="#0FA3B1" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="analytics-links-table">
                    {data.topLinks.slice(0, 6).map((link) => (
                      <div key={link.url} className="analytics-link-row">
                        <a href={link.url} target="_blank" rel="noopener noreferrer" title={link.url}>
                          {truncateUrl(link.url, 48)} <ExternalLink size={11} />
                        </a>
                        <span><strong>{link.clicks}</strong> ({link.sharePercent} %)</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="analytics-panel-empty"><MousePointerClick size={18} /> Aucun clic suivi pour ce périmètre.</div>
              )}
            </article>

            <article className="card-surface analytics-panel">
              <div className="analytics-panel-head">
                <div>
                  <span className="eyebrow text-teal">GÉOGRAPHIE</span>
                  <h2>Top pays & villes</h2>
                </div>
                <Globe2 size={17} />
              </div>
              {data.breakdowns.countries.length || data.breakdowns.cities.length ? (
                <div className="analytics-geo-split">
                  <div>
                    <h3><Globe2 size={13} /> Pays</h3>
                    {data.breakdowns.countries.length ? data.breakdowns.countries.map((entry) => (
                      <div key={entry.name} className="geo-bar-row">
                        <div className="geo-bar-label"><span>{entry.name}</span><strong>{entry.value} ({entry.percent} %)</strong></div>
                        <div className="geo-bar-track"><span style={{ width: `${Math.max(entry.percent, 4)}%` }} /></div>
                      </div>
                    )) : <p className="geo-empty">Non disponible</p>}
                  </div>
                  <div>
                    <h3><MapPin size={13} /> Villes</h3>
                    {data.breakdowns.cities.length ? data.breakdowns.cities.map((entry) => (
                      <div key={entry.name} className="geo-bar-row">
                        <div className="geo-bar-label"><span>{entry.name}</span><strong>{entry.value} ({entry.percent} %)</strong></div>
                        <div className="geo-bar-track"><span className="geo-city-bar" style={{ width: `${Math.max(entry.percent, 4)}%` }} /></div>
                      </div>
                    )) : <p className="geo-empty">Non disponible</p>}
                  </div>
                </div>
              ) : (
                <div className="analytics-panel-empty"><Globe2 size={18} /> Les données géographiques proviennent des en-têtes Vercel lors des prochaines ouvertures/clics.</div>
              )}
            </article>
          </section>

          {/* Email Click Heatmap Overlay when a single campaign is selected */}
          {data.selectedCampaign && data.selectedCampaign.blocks.length > 0 && (
            <article className="card-surface analytics-panel">
              <div className="analytics-panel-head">
                <div>
                  <span className="eyebrow text-teal">CARTE DE CHALEUR E-MAIL</span>
                  <h2>Zones cliquées dans « {data.selectedCampaign.name} »</h2>
                  <p>Superposition des clics suivis directement sur les blocs d’appel à l’action du message.</p>
                </div>
                <Flame size={17} />
              </div>
              <div className="email-heatmap-frame">
                <div className="email-heatmap-header">ASSURIALIS · <small>{data.selectedCampaign.subject || 'Objet'}</small></div>
                <div className="email-heatmap-body">
                  {data.selectedCampaign.blocks.map((block) => {
                    if (block.type === 'heading') return <h3 key={block.id}>{block.text}</h3>;
                    if (block.type === 'paragraph') return <p key={block.id}>{block.text}</p>;
                    if (block.type === 'divider') return <hr key={block.id} />;
                    if (block.type === 'spacer') return <div key={block.id} style={{ height: block.height }} />;
                    if (block.type === 'image') return <p key={block.id} style={{ fontSize: 12.5, color: '#4f647d' }}>[Image : {block.alt || block.url}]</p>;
                    if (block.type === 'html') return <p key={block.id} style={{ fontSize: 12.5, color: '#0a7f8a', fontWeight: 600 }}>[Bloc HTML personnalisé]</p>;
                    if (block.type !== 'button') return null;
                    const stats = data.clickByBlock[block.id] ?? { clicks: 0, uniqueClicks: 0, url: block.url };
                    const total = data.kpis.clicksTotal || 1;
                    const pct = stats.clicks > 0 ? Math.round((stats.clicks / total) * 1000) / 10 : 0;
                    const intensity = stats.clicks === 0 ? 'cold' : pct >= 50 ? 'hot' : pct >= 20 ? 'warm' : 'mild';
                    return (
                      <div key={block.id} className={`email-heat-cta heat-${intensity}`}>
                        <span className="email-heat-btn">{block.text}</span>
                        <span className="email-heat-badge">
                          <Flame size={12} /> {stats.clicks} clic{stats.clicks > 1 ? 's' : ''} ({pct} %)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </article>
          )}
        </>
      )}

      {/* Per-contact timeline */}
      {data && (
        <section className="card-surface analytics-panel analytics-contacts-panel">
          <div className="analytics-panel-head">
            <div>
              <span className="eyebrow text-teal">CHRONOLOGIE PAR CONTACT</span>
              <h2>Détail des interactions</h2>
              <p>Identifiez rapidement les contacts qui ont ouvert sans cliquer ou vos leads les plus chauds.</p>
            </div>
            <Sparkles size={17} />
          </div>

          <div className="analytics-filter-pills no-print">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                className={`filter-pill ${filter === opt.key ? 'active' : ''}`}
                onClick={() => { setFilter(opt.key); setPage(1); setExpandedDelivery(null); }}
              >
                <span>{opt.label}</span>
                <b>{(data.filterCounts[opt.key] ?? 0).toLocaleString('fr-FR')}</b>
              </button>
            ))}
          </div>

          <div className="analytics-contacts-search no-print">
            <label className="search-field">
              <Search size={16} strokeWidth={2.2} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un nom, e-mail ou campagne…"
              />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label="Effacer"><X size={13} /></button>
              )}
            </label>
          </div>

          {loading ? (
            <div className="campaign-loading"><LoaderCircle size={17} className="campaign-spin" /> Chargement de la chronologie…</div>
          ) : data.contacts.length ? (
            <>
              <div className="contacts-table-scroll">
                <table className="contacts-table analytics-contacts-table">
                  <thead>
                    <tr>
                      <th>CONTACT</th>
                      <th>CAMPAGNE</th>
                      <th>STATUT</th>
                      <th>OUVERTURES</th>
                      <th>CLICS</th>
                      <th>SCORE</th>
                      <th>DERNIÈRE ACTIVITÉ</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.contacts.map((row) => {
                      const isExpanded = expandedDelivery === row.deliveryId;
                      return (
                        <FragmentRow
                          key={row.deliveryId}
                          row={row}
                          isExpanded={isExpanded}
                          onToggle={() => setExpandedDelivery(isExpanded ? null : row.deliveryId)}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="table-footer no-print">
                <span><strong>{data.pagination.total.toLocaleString('fr-FR')}</strong> contact{data.pagination.total > 1 ? 's' : ''}</span>
                <div className="pagination-controls">
                  <button type="button" disabled={data.pagination.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Page précédente">
                    <ChevronLeft size={14} />
                  </button>
                  <span>Page <strong>{data.pagination.page}</strong> / {data.pagination.pages}</span>
                  <button type="button" disabled={data.pagination.page >= data.pagination.pages} onClick={() => setPage((p) => Math.min(data.pagination.pages, p + 1))} aria-label="Page suivante">
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="analytics-panel-empty">
              <Users size={18} /> Aucun contact ne correspond à ce filtre.
            </div>
          )}
        </section>
      )}
    </motion.div>
  );
}

function FragmentRow({ row, isExpanded, onToggle }: { row: ContactEngagementRow; isExpanded: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className={isExpanded ? 'row-selected' : ''} onClick={onToggle} style={{ cursor: 'pointer' }}>
        <td>
          <div className="contact-identity">
            <strong>{row.fullName}</strong>
            <small>{row.email}</small>
          </div>
        </td>
        <td><span>{row.campaignName}</span></td>
        <td>
          <span className={`status-pill status-${row.deliveryStatus === 'SENT' ? 'active' : row.deliveryStatus === 'BOUNCED' ? 'bounced' : row.deliveryStatus === 'COMPLAINED' ? 'complained' : 'unsubscribed'}`}>
            <span />{DELIVERY_STATUS_FR[row.deliveryStatus] ?? row.deliveryStatus}
          </span>
        </td>
        <td>
          <div className="analytics-open-cell">
            <strong>{row.humanOpenCount}</strong>
            {row.machineOpenCount > 0 && (
              <span className="mpp-chip" title="Ouverture(s) automatique(s) Apple MPP / scanner">
                <Bot size={10} /> +{row.machineOpenCount} auto
              </span>
            )}
          </div>
        </td>
        <td>
          <strong style={{ color: row.clickCount > 0 ? '#0B2A5B' : '#9aa6b4' }}>{row.clickCount}</strong>
        </td>
        <td>
          <div className="engagement-cell">
            <span className="engagement-score">{row.engagementScore}</span>
            <span className="engagement-track"><span style={{ width: `${Math.min(100, row.engagementScore)}%` }} /></span>
          </div>
        </td>
        <td>{formatDateTime(row.lastClickedAt ?? row.lastOpenedAt)}</td>
        <td>
          <button type="button" className="row-action" aria-label={isExpanded ? 'Réduire' : 'Voir la chronologie'}>
            {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </td>
      </tr>
      {isExpanded && (
        <tr className="timeline-expand-row">
          <td colSpan={8}>
            <div className="contact-event-timeline">
              {row.events.length ? row.events.map((ev, i) => (
                <div key={`${ev.type}-${ev.occurredAt}-${i}`} className="contact-event-item">
                  <span className={`contact-event-dot ${ev.type === 'CLICK' ? 'dot-click' : ev.type === 'BOUNCED' || ev.type === 'COMPLAINED' ? 'dot-bad' : ev.isMachineOpen ? 'dot-bot' : 'dot-open'}`} />
                  <div>
                    <strong>
                      {EVENT_LABELS_FR[ev.type] ?? ev.type}
                      {ev.isMachineOpen && <em className="mpp-chip"><Bot size={10} /> Auto / MPP</em>}
                    </strong>
                    <small>
                      {[ev.device, ev.emailClient, ev.city && ev.country ? `${ev.city}, ${ev.country}` : ev.country].filter(Boolean).join(' · ') || 'Détails techniques non renseignés'}
                    </small>
                    {ev.url && <span className="contact-event-url">{ev.url}</span>}
                  </div>
                  <time>{formatDateTime(ev.occurredAt)}</time>
                </div>
              )) : (
                <span className="geo-empty">Aucun événement détaillé enregistré pour cet envoi.</span>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  trend,
  inverseTrend = false,
  tint,
  loading,
}: {
  icon: typeof Send;
  label: string;
  value: string;
  sub: string;
  trend: number | null;
  inverseTrend?: boolean;
  tint: string;
  loading: boolean;
}) {
  const isPositive = trend !== null && trend > 0;
  const isGood = trend !== null && trend !== 0 && (inverseTrend ? trend < 0 : trend > 0);
  return (
    <article className="metric-card analytics-kpi-card card-surface">
      <div className="metric-top">
        <span className={`metric-icon metric-${tint}`}><Icon size={17} /></span>
        {trend !== null && trend !== 0 && (
          <span className={`kpi-trend ${isGood ? 'trend-good' : 'trend-bad'}`}>
            {isPositive ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {Math.abs(trend).toLocaleString('fr-FR')} pt
          </span>
        )}
      </div>
      <div className="metric-value">{loading ? <span className="skeleton skeleton-number" /> : value}</div>
      <div className="metric-label">{label}</div>
      <div className="metric-note">{sub}</div>
    </article>
  );
}

function DonutPanel({
  title,
  eyebrow,
  entries,
  emptyText,
}: {
  title: string;
  eyebrow: string;
  entries: BreakdownEntry[];
  emptyText: string;
}) {
  return (
    <article className="card-surface analytics-panel">
      <div className="analytics-panel-head">
        <div>
          <span className="eyebrow text-teal">{eyebrow}</span>
          <h2>{title}</h2>
        </div>
        <FileText size={17} />
      </div>
      {entries.length ? (
        <div className="donut-layout">
          <div className="donut-chart-wrap">
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={entries} dataKey="value" nameKey="name" innerRadius={52} outerRadius={80} paddingAngle={2}>
                  {entries.map((entry, idx) => (
                    <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e4ebf2', fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="donut-legend">
            {entries.map((entry, idx) => (
              <div key={entry.name} className="donut-legend-row">
                <i style={{ background: CHART_COLORS[idx % CHART_COLORS.length] }} />
                <span>{entry.name}</span>
                <strong>{entry.percent.toLocaleString('fr-FR')} %</strong>
                <small>{entry.value}</small>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="analytics-panel-empty"><FileSpreadsheet size={18} /> {emptyText}</div>
      )}
    </article>
  );
}
