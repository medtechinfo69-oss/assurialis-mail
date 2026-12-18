'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

type SmsCampaign = {
  id: string;
  name: string;
  status: string;
  _count?: { messages: number };
  stats?: Record<string, number>;
};
type ContactList = { id: string; name: string };
type CampaignResponse = {
  campaign: SmsCampaign;
  queued: number;
  consentMissing?: string[];
};

export default function SmsPage() {
  const [data, setData] = useState<SmsCampaign[]>([]);
  const [lists, setLists] = useState<ContactList[]>([]);
  const [form, setForm] = useState({ name: '', message: '', senderId: '', listId: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [estimate, setEstimate] = useState({ encoding: 'GSM-7', segments: 1 });
  const [scheduledAt, setScheduledAt] = useState('');
  const [twilioSid, setTwilioSid] = useState('');
  const [twilioToken, setTwilioToken] = useState('');
  const [providerReady, setProviderReady] = useState(false);
  const [providerMessage, setProviderMessage] = useState('');

  useEffect(() => {
    fetch('/api/sms/campaigns')
      .then((response) => response.json() as Promise<{ campaigns?: SmsCampaign[] }>)
      .then((result) => setData(result.campaigns ?? []));
    fetch('/api/contact-lists')
      .then((response) => response.json() as Promise<{ lists?: ContactList[] }>)
      .then((result) => setLists(result.lists ?? []));
    fetch('/api/settings/providers')
      .then((response) => response.json() as Promise<{ providers?: { channel: string; provider: string; configured: boolean; isDefault: boolean }[] }>)
      .then((result) => setProviderReady(Boolean(result.providers?.some((provider) => provider.channel === 'sms' && provider.provider === 'twilio' && provider.configured && provider.isDefault))));
  }, []);

  const count = (value: string) => {
    const gsm = /^[\u0000-\u007f£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà]*$/.test(value);
    const characters = [...value].length;
    setEstimate({
      encoding: gsm ? 'GSM-7' : 'Unicode',
      segments: characters <= (gsm ? 160 : 70) ? 1 : Math.ceil(characters / (gsm ? 153 : 67)),
    });
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/sms/campaigns', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...form,
          ...(scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}),
        }),
      });
      const result = await response.json() as CampaignResponse & { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Impossible de créer la campagne.');
      setData((previous) => [result.campaign, ...previous]);
      setError(result.consentMissing?.length
        ? `Campagne bloquée. Consentement manquant : ${result.consentMissing.join(', ')}`
        : `${result.queued} destinataires ajoutés à la file.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de créer la campagne.');
    } finally {
      setBusy(false);
    }
  }

  async function saveTwilio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setProviderMessage('');
    try {
      const response = await fetch('/api/settings/providers', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel: 'sms', provider: 'twilio', isDefault: true, credentials: JSON.stringify({ accountSid: twilioSid.trim(), authToken: twilioToken }) }) });
      if (!response.ok) throw new Error('Impossible d’enregistrer la configuration Twilio.');
      setProviderReady(true); setTwilioSid(''); setTwilioToken(''); setProviderMessage('Configuration Twilio enregistrée de façon chiffrée.');
    } catch (cause) { setProviderMessage(cause instanceof Error ? cause.message : 'Erreur de configuration.'); }
  }

  return (
    <section className="workspace-page">
      <header className="page-header">
        <div><p className="eyebrow">MESSAGERIE</p><h1>Campagnes SMS</h1><p>SMS avec consentement, suivi et désinscription STOP.</p></div>
      </header>
      <form className="panel" onSubmit={saveTwilio} style={{ marginBottom: 20 }}>
        <h2>Configuration du fournisseur SMS</h2>
        <p>{providerReady ? 'Twilio est configuré. Enregistrez à nouveau pour remplacer les identifiants.' : 'Configurez Twilio pour activer l’envoi. Les identifiants sont chiffrés avant stockage.'}</p>
        <label>Account SID<input required autoComplete="off" value={twilioSid} onChange={(event) => setTwilioSid(event.target.value)} placeholder="AC…" /></label>
        <label>Auth Token<input required type="password" autoComplete="new-password" value={twilioToken} onChange={(event) => setTwilioToken(event.target.value)} /></label>
        <button type="submit">Enregistrer Twilio</button>
        {providerMessage && <p role="status">{providerMessage}</p>}
      </form>
      <div className="workspace-grid">
        <form className="panel" onSubmit={submit}>
          <h2>Nouvelle campagne</h2>
          <label>Nom<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>Message<textarea required maxLength={1900} value={form.message} onChange={(event) => { setForm({ ...form, message: event.target.value }); count(`${event.target.value}\nSTOP SMS`); }} placeholder="Bonjour {prenom}, votre contrat…" /></label>
          <small>{estimate.encoding} · {estimate.segments} segment(s) estimé(s) · STOP SMS ajouté automatiquement</small>
          <label>Sender ID<input required maxLength={11} value={form.senderId} onChange={(event) => setForm({ ...form, senderId: event.target.value })} /></label>
          <label>Liste<select required value={form.listId} onChange={(event) => setForm({ ...form, listId: event.target.value })}><option value="">Choisir une liste</option>{lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}</select></label>
          <label>Programmer (UTC, facultatif)<input type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} /></label>
          <button disabled={busy}>{busy ? 'Enregistrement…' : 'Créer la campagne'}</button>
          {error && <p role="status">{error}</p>}
        </form>
        <div className="panel">
          <h2>Campagnes récentes</h2>
          {data.length ? data.map((campaign) => <article key={campaign.id}><strong>{campaign.name}</strong><p>{campaign.status} · {campaign._count?.messages ?? 0} messages · delivered {campaign.stats?.delivered ?? 0} · failed {campaign.stats?.failed ?? 0}</p></article>) : <p>Aucune campagne SMS.</p>}
        </div>
      </div>
    </section>
  );
}
