'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, MessageSquareText, Send, Trash2 } from 'lucide-react';

type SmsCampaign = {
  id: string;
  name: string;
  status: string;
  _count?: { messages: number };
  stats?: Record<string, number>;
};
type ContactList = { id: string; name: string };
type TwilioContentTemplate = { sid: string; name: string; language: string; types: Record<string, unknown>; variables: Record<string, string> };
type SmsContact = { id: string; email: string; prenom: string; nom: string; phone: string | null; consentTextVersion: string | null; consentSource: string | null; consentAt: string | null };
type CampaignResponse = {
  campaign: SmsCampaign;
  queued: number;
  sentImmediately?: number;
  pending?: number;
  immediateFailures?: number;
  immediateErrors?: string[];
  consentMissing?: string[];
  skippedWithoutPhone?: number;
};

export default function SmsPage() {
  const [data, setData] = useState<SmsCampaign[]>([]);
  const [lists, setLists] = useState<ContactList[]>([]);
  const [audienceMode, setAudienceMode] = useState<'list' | 'contacts'>('list');
  const [contacts, setContacts] = useState<SmsContact[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [form, setForm] = useState({ name: '', message: '', senderId: '', listId: '' });
  const [twilioTemplates, setTwilioTemplates] = useState<TwilioContentTemplate[]>([]);
  const [selectedContentSid, setSelectedContentSid] = useState('NAME:sms_event_notifications');
  const [contentVariables, setContentVariables] = useState<Record<string, string>>({});
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [templateMessage, setTemplateMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [estimate, setEstimate] = useState({ encoding: 'GSM-7', segments: 1 });
  const [twilioSid, setTwilioSid] = useState('');
  const [twilioToken, setTwilioToken] = useState('');
  const [providerReady, setProviderReady] = useState(false);
  const [providerMessage, setProviderMessage] = useState('');
  const [savingProvider, setSavingProvider] = useState(false);
  const [deletingCampaignId, setDeletingCampaignId] = useState<string | null>(null);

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

  useEffect(() => {
    if (audienceMode !== 'contacts') return;
    const controller = new AbortController();
    const query = new URLSearchParams({ page: '1', pageSize: '100' });
    if (contactSearch.trim()) query.set('q', contactSearch.trim());
    fetch(`/api/contacts?${query.toString()}`, { signal: controller.signal })
      .then((response) => response.json() as Promise<{ contacts?: SmsContact[] }>)
      .then((result) => setContacts(result.contacts ?? []))
      .catch(() => { if (!controller.signal.aborted) setContacts([]); });
    return () => controller.abort();
  }, [audienceMode, contactSearch]);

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
          name: form.name,
          message: form.message,
          senderId: form.senderId,
          ...(selectedContentSid ? { contentSid: selectedContentSid, contentVariables } : {}),
          ...(audienceMode === 'list' ? { listId: form.listId } : { contactIds: selectedContactIds }),
        }),
      });
      const result = await response.json() as CampaignResponse & { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Impossible de créer la campagne.');
      setData((previous) => [result.campaign, ...previous]);
      const providerError = result.immediateErrors?.[0];
      setError(`${result.sentImmediately ?? 0} SMS envoyé(s) immédiatement${result.immediateFailures ? `, ${result.immediateFailures} échec(s) à vérifier` : ''}.${providerError ? ` Erreur Twilio : ${providerError}` : ''}${result.pending ? ` ${result.pending} reste(nt) en file pour le traitement suivant.` : ''}${result.skippedWithoutPhone ? ` ${result.skippedWithoutPhone} contact(s) ignoré(s) sans numéro valide.` : ''}`);
      setSelectedContactIds([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de créer la campagne.');
    } finally {
      setBusy(false);
    }
  }

  async function loadTwilioTemplates() {
    setLoadingTemplates(true); setTemplateMessage('');
    try {
      const response = await fetch('/api/settings/providers/twilio-content', { cache: 'no-store' });
      const payload = await response.json() as { templates?: TwilioContentTemplate[]; error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Impossible de charger les modèles Twilio.');
      setTwilioTemplates(payload.templates ?? []);
      setTemplateMessage(payload.templates?.length ? `${payload.templates.length} modèle(s) chargé(s) depuis Twilio.` : 'Aucun modèle Content accessible pour ce compte. Les modèles prédéfinis d’essai peuvent ne pas être exposés par Content API.');
    } catch (cause) { setTemplateMessage(cause instanceof Error ? cause.message : 'Erreur lors du chargement des modèles Twilio.'); }
    finally { setLoadingTemplates(false); }
  }

  function selectContentTemplate(sid: string) {
    setSelectedContentSid(sid);
    const template = twilioTemplates.find((item) => item.sid === sid);
    setContentVariables(Object.fromEntries(Object.keys(template?.variables ?? {}).map((key) => [key, template?.variables[key] ?? ''])));
  }

  async function saveTwilio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setProviderMessage(''); setSavingProvider(true);
    try {
      const response = await fetch('/api/settings/providers', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel: 'sms', provider: 'twilio', isDefault: true, credentials: JSON.stringify({ accountSid: twilioSid.trim(), authToken: twilioToken }) }) });
      if (!response.ok) throw new Error('Impossible d’enregistrer la configuration Twilio.');
      setProviderReady(true); setTwilioSid(''); setTwilioToken(''); setProviderMessage('Identifiants enregistrés de façon chiffrée. Configurez ensuite l’URL du webhook Twilio indiquée ci-dessous.');
    } catch (cause) { setProviderMessage(cause instanceof Error ? cause.message : 'Erreur de configuration.'); }
    finally { setSavingProvider(false); }
  }

  async function deleteCampaign(campaign: SmsCampaign) {
    if (!window.confirm(`Supprimer définitivement la campagne « ${campaign.name} » et son historique de messages ?`)) return;
    setDeletingCampaignId(campaign.id);
    try {
      const response = await fetch(`/api/sms/campaigns/${campaign.id}`, { method: 'DELETE' });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Suppression impossible.');
      setData((current) => current.filter((item) => item.id !== campaign.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Suppression impossible.');
    } finally {
      setDeletingCampaignId(null);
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
        <div><p className="eyebrow">MESSAGERIE · SMS</p><h1>Campagnes SMS</h1><p>Envoyez uniquement aux contacts consentants, suivez la livraison et respectez STOP.</p></div>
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
      <div className="sms-layout">
        <form className="card-surface sms-campaign-card" onSubmit={submit}>
          <div className="sms-section-heading"><div><span className="sms-card-eyebrow">CAMPAGNE</span><h2>Nouvelle campagne</h2></div></div>
          <label>Nom<input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>{selectedContentSid ? 'Message de secours / note interne (optionnel avec modèle)' : 'Message'}<textarea required={!selectedContentSid} maxLength={1900} value={form.message} onChange={(event) => { setForm({ ...form, message: event.target.value }); count(`${event.target.value}\nSTOP SMS`); }} placeholder="Bonjour {prenom}, votre contrat…" /></label>
          <small>{selectedContentSid ? 'Le modèle Twilio choisi est envoyé à la place du texte ci-dessus ; vérifiez qu’il inclut vos mentions de conformité et de désinscription.' : `${estimate.encoding} · ${estimate.segments} segment(s) estimé(s) · STOP SMS ajouté automatiquement`}</small>
          <div className="sms-template-picker">
            <div className="sms-section-heading"><div><span className="sms-card-eyebrow">MODÈLES TWILIO</span><h2>Modèle d’essai (facultatif)</h2><p>Chargez les modèles Content accessibles avec les identifiants Twilio configurés.</p></div><button type="button" className="button-secondary" onClick={() => void loadTwilioTemplates()} disabled={!providerReady || loadingTemplates}>{loadingTemplates ? 'Chargement…' : 'Charger depuis Twilio'}</button></div>
            <label>Modèle<select value={selectedContentSid} onChange={(event) => selectContentTemplate(event.target.value)}><option value="NAME:sms_event_notifications">Modèle prédéfini d’essai · sms_event_notifications</option><option value="">Texte libre (nécessite un compte autorisé aux SMS personnalisés)</option>{twilioTemplates.map((template) => <option value={template.sid} key={template.sid}>{template.name} · {template.sid}</option>)}</select></label>
            {selectedContentSid && !selectedContentSid.startsWith('NAME:') && <small>Pour personnaliser avec le prénom du destinataire, saisissez <code>{'{prenom}'}</code> dans la valeur d’une variable.</small>}
            {selectedContentSid && !selectedContentSid.startsWith('NAME:') && Object.keys(contentVariables).map((key) => <label key={key}>Variable {key}<input required value={contentVariables[key] ?? ''} onChange={(event) => setContentVariables((current) => ({ ...current, [key]: event.target.value }))} placeholder={twilioTemplates.find((item) => item.sid === selectedContentSid)?.variables[key] ?? `Valeur ${key}`} /></label>)}
            {templateMessage && <small role="status">{templateMessage}</small>}
          </div>
          <label>Sender ID / numéro Twilio<input required maxLength={16} value={form.senderId} onChange={(event) => setForm({ ...form, senderId: event.target.value })} placeholder="+216… ou identifiant validé" /></label>
          <label>Audience<select value={audienceMode} onChange={(event) => setAudienceMode(event.target.value as 'list' | 'contacts')}><option value="list">Toute une liste</option><option value="contacts">Contacts choisis</option></select></label>
          {audienceMode === 'list' ? (
            <label>Liste<select required value={form.listId} onChange={(event) => setForm({ ...form, listId: event.target.value })}><option value="">Choisir une liste</option>{lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}</select></label>
          ) : (
            <div className="sms-contact-picker">
              <label>Rechercher des contacts<input value={contactSearch} onChange={(event) => setContactSearch(event.target.value)} placeholder="Nom, prénom ou e-mail" /></label>
              <div className="sms-contact-picker-list" role="group" aria-label="Choisir des contacts">
                {contacts.length ? contacts.map((contact) => <label className="sms-contact-option" key={contact.id}>
                  <input type="checkbox" checked={selectedContactIds.includes(contact.id)} onChange={(event) => setSelectedContactIds((current) => event.target.checked ? [...new Set([...current, contact.id])] : current.filter((id) => id !== contact.id))} />
                  <span><strong>{[contact.prenom, contact.nom].filter(Boolean).join(' ') || contact.email}</strong><small>{contact.email} · {contact.phone ?? 'Aucun téléphone'}</small></span>
                  <em className={contact.phone && contact.consentTextVersion && contact.consentSource && contact.consentAt ? 'is-eligible' : 'is-ineligible'}>{contact.phone && contact.consentTextVersion && contact.consentSource && contact.consentAt ? 'SMS prêt' : 'À compléter'}</em>
                </label>) : <p className="sms-contact-empty">Aucun contact trouvé.</p>}
              </div>
              <small>{selectedContactIds.length} contact(s) sélectionné(s). Ajoutez un téléphone et la version du consentement SMS sur la fiche contact si nécessaire.</small>
            </div>
          )}
          <small>L’envoi démarre dès la création. Le premier lot part immédiatement; les éventuels SMS restants restent en file de traitement.</small>
          <button className="button-primary sms-create-button" disabled={busy || !providerReady || (audienceMode === 'contacts' && selectedContactIds.length === 0)}>{busy ? 'Enregistrement…' : !providerReady ? 'Configurez Twilio pour continuer' : 'Créer et envoyer maintenant'}</button>
          {error && <p className="sms-feedback" role="status">{error}</p>}
        </form>
        <div className="card-surface sms-campaign-list-card">
          <div className="sms-section-heading"><div><span className="sms-card-eyebrow">ACTIVITÉ</span><h2>Campagnes récentes</h2></div></div>
          {data.length ? <div className="sms-campaign-list">{data.map((campaign) => <article className="sms-campaign-row" key={campaign.id}><span className="sms-campaign-icon">SMS</span><div><strong>{campaign.name}</strong><p><span className={`sms-status status-${campaign.status.toLowerCase()}`}>{campaign.status}</span><span>{campaign._count?.messages ?? 0} messages</span><span>{campaign.stats?.delivered ?? 0} remis</span><span>{campaign.stats?.failed ?? 0} échoués</span></p></div><button type="button" className="sms-delete-button" aria-label={`Supprimer ${campaign.name}`} title="Supprimer la campagne et son historique" disabled={deletingCampaignId === campaign.id} onClick={() => void deleteCampaign(campaign)}><Trash2 size={16} /></button></article>)}</div> : <div className="sms-empty"><span>SMS</span><strong>Aucune campagne pour le moment</strong><p>Créez une campagne après avoir configuré Twilio et validé le consentement de vos contacts.</p></div>}
        </div>
      </div>
    </section>
  );
}
