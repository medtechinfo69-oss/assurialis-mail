'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, LoaderCircle, MessageSquareText, RefreshCw, Send } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type CampaignMetric = { id: string; name: string; senderId: string; status: string; total: number; sent: number; delivered: number; failed: number; queued: number; createdAt: string };
type SmsAnalytics = {
  summary: { campaigns: number; sent: number; delivered: number; deliveryRate: number; failed: number; queued: number; suppressed: number };
  daily: Array<{ date: string; sent: number; delivered: number; failed: number }>;
  campaigns: CampaignMetric[];
  truncated: boolean;
};

function fmtDate(value: string) {
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' }).format(new Date(value));
}

export function SmsAnalyticsPanel() {
  const [days, setDays] = useState('30');
  const [data, setData] = useState<SmsAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/sms/analytics?days=${encodeURIComponent(days)}`, { cache: 'no-store' });
      const payload = await response.json() as SmsAnalytics & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Analyse SMS indisponible.');
      setData(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de charger les analyses SMS.');
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section className="sms-analytics-panel card-surface" id="sms">
      <div className="sms-analytics-heading">
        <div>
          <span className="eyebrow text-teal"><span className="eyebrow-dot" /> SMS.TO · ANALYSES</span>
          <h2>Résultats des campagnes SMS</h2>
          <p>Suivez l’acceptation par SMS.to et les livraisons confirmées séparément. « Envoyé » ne signifie pas nécessairement « livré ».</p>
        </div>
        <div className="sms-analytics-actions">
          <select aria-label="Période d’analyse SMS" value={days} onChange={(event) => setDays(event.target.value)}>
            <option value="30">30 derniers jours</option><option value="90">90 derniers jours</option><option value="365">12 derniers mois</option><option value="all">Tout l’historique</option>
          </select>
          <button type="button" className="button-secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={loading ? 'campaign-spin' : ''} /> Actualiser</button>
        </div>
      </div>
      {error && <div className="campaign-error-banner"><AlertTriangle size={15} /><span>{error}</span><button type="button" onClick={() => void load()}>Réessayer</button></div>}
      <div className="sms-analytics-kpis">
        <Metric icon={<MessageSquareText size={17} />} label="Campagnes" value={data?.summary.campaigns} tint="navy" loading={loading && !data} />
        <Metric icon={<Send size={17} />} label="Acceptés par SMS.to" value={data?.summary.sent} tint="blue" loading={loading && !data} />
        <Metric icon={<CheckCircle2 size={17} />} label="Livrés confirmés" value={data?.summary.delivered} sub={data ? `${data.summary.deliveryRate.toLocaleString('fr-FR')} % des acceptés` : ''} tint="green" loading={loading && !data} />
        <Metric icon={<AlertTriangle size={17} />} label="Échecs / non remis" value={data?.summary.failed} tint="rose" loading={loading && !data} />
        <Metric icon={<Activity size={17} />} label="En attente" value={data?.summary.queued} sub={data ? `${data.summary.suppressed.toLocaleString('fr-FR')} supprimés` : ''} tint="amber" loading={loading && !data} />
      </div>
      {data?.truncated && <p className="sms-analytics-note">La courbe utilise un échantillon limité aux 20 000 messages les plus anciens de la période.</p>}
      <div className="sms-analytics-chart">
        <div className="analytics-panel-head"><div><span className="eyebrow text-teal">TENDANCE</span><h3>Acceptés, livrés et échoués par jour</h3></div></div>
        {data?.daily.length ? <div className="sms-analytics-chart-box"><ResponsiveContainer width="100%" height="100%"><BarChart data={data.daily} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
          <CartesianGrid stroke="#e8eef4" vertical={false} />
          <XAxis dataKey="date" tickFormatter={fmtDate} tick={{ fill: '#6b7f95', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis allowDecimals={false} tick={{ fill: '#6b7f95', fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip labelFormatter={(value) => fmtDate(String(value))} />
          <Bar dataKey="sent" name="Acceptés par SMS.to" fill="#0B2A5B" radius={[4, 4, 0, 0]} />
          <Bar dataKey="delivered" name="Livrés confirmés" fill="#0FA3B1" radius={[4, 4, 0, 0]} />
          <Bar dataKey="failed" name="Échecs" fill="#d65b61" radius={[4, 4, 0, 0]} />
        </BarChart></ResponsiveContainer></div> : <div className="sms-analytics-empty">{loading ? <LoaderCircle size={18} className="campaign-spin" /> : 'Aucun envoi SMS dans cette période.'}</div>}
      </div>
      <div className="sms-analytics-campaigns">
        <div className="analytics-panel-head"><div><span className="eyebrow text-teal">DÉTAIL</span><h3>Campagnes récentes</h3></div></div>
        {data?.campaigns.length ? <div className="sms-analytics-table-wrap"><table className="sms-analytics-table"><thead><tr><th>Campagne</th><th>État</th><th>Acceptés</th><th>Livrés</th><th>Échecs</th><th>En attente</th></tr></thead><tbody>
          {data.campaigns.map((campaign) => <tr key={campaign.id}><td><strong>{campaign.name}</strong><small>{campaign.senderId} · {fmtDate(campaign.createdAt)}</small></td><td><span className={`sms-status status-${campaign.status.toLowerCase()}`}>{campaign.status}</span></td><td>{campaign.sent.toLocaleString('fr-FR')}</td><td>{campaign.delivered.toLocaleString('fr-FR')}</td><td>{campaign.failed.toLocaleString('fr-FR')}</td><td>{campaign.queued.toLocaleString('fr-FR')}</td></tr>)}
        </tbody></table></div> : <div className="sms-analytics-empty">{loading ? <LoaderCircle size={18} className="campaign-spin" /> : 'Aucune campagne SMS pour cette période.'}</div>}
      </div>
    </section>
  );
}

function Metric({ icon, label, value, sub, tint, loading }: { icon: React.ReactNode; label: string; value?: number; sub?: string; tint: string; loading: boolean }) {
  return <article className="sms-analytics-kpi"><span className={`sms-analytics-kpi-icon tint-${tint}`}>{icon}</span><div><small>{label}</small><strong>{loading ? '—' : (value ?? 0).toLocaleString('fr-FR')}</strong>{sub && <em>{sub}</em>}</div></article>;
}
