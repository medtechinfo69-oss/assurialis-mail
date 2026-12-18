'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, MessageSquareText, Send } from 'lucide-react';

type SmsCampaign = {
  id: string;
  name: string;
  status: string;
  _count?: { messages: number };
  stats?: Record<string, number>;
};

export default function SmsPage() {
  const [data, setData] = useState<SmsCampaign[]>([]);
  const [twilioSid, setTwilioSid] = useState('');
  const [twilioToken, setTwilioToken] = useState('');
  const [providerReady, setProviderReady] = useState(false);
  const [providerMessage, setProviderMessage] = useState('');
  const [savingProvider, setSavingProvider] = useState(false);

  useEffect(() => {
    fetch('/api/sms/campaigns')
      .then((response) => response.json() as Promise<{ campaigns?: SmsCampaign[] }>)
      .then((result) => setData(result.campaigns ?? []));
    fetch('/api/settings/providers')
      .then((response) => response.json() as Promise<{ providers?: { channel: string; provider: string; configured: boolean; isDefault: boolean }[] }>)
      .then((result) => setProviderReady(Boolean(result.providers?.some((provider) => provider.channel === 'sms' && provider.provider === 'twilio' && provider.configured && provider.isDefault))));
  }, []);

  async function saveTwilio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProviderMessage('');
    setSavingProvider(true);
    try {
      const response = await fetch('/api/settings/providers', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel: 'sms', provider: 'twilio', isDefault: true, credentials: JSON.stringify({ accountSid: twilioSid.trim(), authToken: twilioToken }) }),
      });
      if (!response.ok) throw new Error('Impossible d’enregistrer la configuration Twilio.');
      setProviderReady(true);
      setTwilioSid('');
      setTwilioToken('');
      setProviderMessage('Identifiants enregistrés de façon chiffrée. Configurez ensuite l’URL du webhook Twilio indiquée ci-dessous.');
    } catch (cause) {
      setProviderMessage(cause instanceof Error ? cause.message : 'Erreur de configuration.');
    } finally {
      setSavingProvider(false);
    }
  }

  const summary = data.reduce((totals, campaign) => ({
    campaigns: totals.campaigns + 1,
    messages: totals.messages + (campaign._count?.messages ?? 0),
    delivered: totals.delivered + (campaign.stats?.delivered ?? 0),
    failed: totals.failed + (campaign.stats?.failed ?? 0),
  }), { campaigns: 0, messages: 0, delivered: 0, failed: 0 });

  return (
    <section className="sms-page">
      <header className="page-heading sms-page-heading">
        <div><p className="eyebrow">MESSAGERIE · SMS</p><h1>Campagnes SMS</h1><p>Consultez le statut de vos SMS et la configuration de Twilio.</p></div>
        <span className={`sms-provider-pill ${providerReady ? 'is-ready' : 'is-pending'}`}><i />{providerReady ? 'Twilio configuré' : 'Configuration requise'}</span>
      </header>
      <div className="sms-metrics-grid" aria-label="Synthèse des campagnes SMS">
        <article className="sms-metric-card"><span className="sms-metric-icon metric-teal"><MessageSquareText size={17} /></span><div><strong>{summary.campaigns.toLocaleString('fr-FR')}</strong><small>Campagnes</small></div></article>
        <article className="sms-metric-card"><span className="sms-metric-icon metric-blue"><Send size={17} /></span><div><strong>{summary.messages.toLocaleString('fr-FR')}</strong><small>Messages en file / envoyés</small></div></article>
        <article className="sms-metric-card"><span className="sms-metric-icon metric-green"><CheckCircle2 size={17} /></span><div><strong>{summary.delivered.toLocaleString('fr-FR')}</strong><small>Distribués</small></div></article>
        <article className="sms-metric-card"><span className="sms-metric-icon metric-rose"><AlertTriangle size={17} /></span><div><strong>{summary.failed.toLocaleString('fr-FR')}</strong><small>Échecs</small></div></article>
      </div>
      <form className="card-surface sms-provider-card" onSubmit={saveTwilio}>
        <div className="sms-section-heading"><div><span className="sms-card-eyebrow">FOURNISSEUR</span><h2>Connecter Twilio</h2><p>Les identifiants sont chiffrés avant stockage. Ils ne seront jamais renvoyés au navigateur.</p></div><span className="sms-provider-logo">T</span></div>
        <div className="sms-provider-fields">
          <label>Account SID<input required autoComplete="off" value={twilioSid} onChange={(event) => setTwilioSid(event.target.value)} placeholder="AC…" /></label>
          <label>Auth Token<input required type="password" autoComplete="new-password" value={twilioToken} onChange={(event) => setTwilioToken(event.target.value)} placeholder={providerReady ? 'Saisi uniquement pour remplacer le secret' : 'Votre secret Twilio'} /></label>
          <button className="button-primary" type="submit" disabled={savingProvider}>{savingProvider ? 'Enregistrement…' : providerReady ? 'Mettre à jour Twilio' : 'Enregistrer Twilio'}</button>
        </div>
        {providerMessage && <p className="sms-feedback" role="status">{providerMessage}</p>}
        <p className="sms-webhook-note"><strong>Webhook de statut / STOP</strong><code>{typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/sms` : '/api/webhooks/sms'}</code><span>Renseignez cette URL dans Twilio. Les requêtes Twilio sont validées avec la signature et l’Auth Token.</span></p>
      </form>
      <div className="card-surface sms-campaign-list-card">
        <div className="sms-section-heading"><div><span className="sms-card-eyebrow">ACTIVITÉ</span><h2>Campagnes récentes</h2></div></div>
        {data.length ? <div className="sms-campaign-list">{data.map((campaign) => <article className="sms-campaign-row" key={campaign.id}><span className="sms-campaign-icon">SMS</span><div><strong>{campaign.name}</strong><p><span className={`sms-status status-${campaign.status.toLowerCase()}`}>{campaign.status}</span><span>{campaign._count?.messages ?? 0} messages</span><span>{campaign.stats?.delivered ?? 0} remis</span><span>{campaign.stats?.failed ?? 0} échoués</span></p></div></article>)}</div> : <div className="sms-empty"><span>SMS</span><strong>Aucune campagne pour le moment</strong><p>Les campagnes existantes apparaîtront ici.</p></div>}
      </div>
    </section>
  );
}
