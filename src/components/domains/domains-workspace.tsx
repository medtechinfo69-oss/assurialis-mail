'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronUp, CircleHelp,
  Clock3, Copy, ExternalLink, Globe2, LoaderCircle, Mail, Pencil, Plus, RefreshCw,
  Send, Settings2, ShieldAlert, ShieldCheck, Trash2, X, Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { normalizeDomainName } from '@/lib/domain-input';

type Provider = 'ses' | 'smtp';
type DnsCheck = { key: string; purpose: string; ok: boolean; actual: string[]; expected: string; available: boolean; checkedAt: string; error?: string };
type DnsRecord = { key: string; purpose: string; type: 'TXT' | 'CNAME'; host: string; queryName: string; value: string; required: boolean; available: boolean; hint?: string; check: DnsCheck | null };
type ManualDkim = { host: string; type: 'TXT' | 'CNAME'; value: string };
type Sender = {
  id: string; displayName: string; email: string; replyTo: string | null; status: 'PENDING_EMAIL' | 'VERIFIED' | 'DISABLED';
  emailVerifiedAt: string | null; verificationExpiresAt: string | null; lastVerificationSentAt: string | null;
};
type Domain = {
  id: string; domain: string; status: 'PENDING' | 'VERIFIED' | 'FAILED'; dkimTokens: string[];
  manualDkimRecords: ManualDkim[] | null; sesVerificationStatus: string | null; sesDkimStatus: string | null;
  verifiedForSending: boolean; trackingDomain: string; lastCheckedAt: string | null;
  bimiLogoUrl: string | null; bimiVmcUrl: string | null; createdAt: string;
  provider: Provider; records: DnsRecord[]; lastCheck: { checkedAt: string | null; ready: boolean } | null; senders: Sender[];
};
type DeliverySettings = {
  id: string; warmupEnabled: boolean; warmupStartedAt: string | null; dailyLimits: number[]; hourlyLimit: number;
  activeLimits: { dayIndex: number | null; dailyLimit: number | null; hourlyLimit: number; started: boolean };
  provider: Provider; providerConfigured: boolean; region: string | null; senderVerificationFrom: string | null;
  smtpSpfIncludeConfigured: boolean; trackingTargetConfigured: boolean;
};
type ProviderResponse = { settings: DeliverySettings };
type DomainResponse = { domains: Domain[] };

const statusMeta = {
  PENDING: { label: 'À configurer', className: 'domain-status-pending' },
  VERIFIED: { label: 'Vérifié', className: 'domain-status-verified' },
  FAILED: { label: 'À corriger', className: 'domain-status-failed' },
} as const;

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

async function responseError(response: Response) {
  const body = await response.json().catch(() => ({}));
  return typeof body.error === 'string' ? body.error : 'Une erreur est survenue.';
}

export function DomainsWorkspace() {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [settings, setSettings] = useState<DeliverySettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [checkId, setCheckId] = useState<string | null>(null);
  const [modal, setModal] = useState<'create' | 'edit' | null>(null);
  const [editingDomain, setEditingDomain] = useState<Domain | null>(null);
  const [saving, setSaving] = useState(false);
  const [senderDomainId, setSenderDomainId] = useState<string | null>(null);
  const [savingSender, setSavingSender] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [warmupDraft, setWarmupDraft] = useState('200, 500, 1000, 2000, 4000, 6000, 10000');
  const [hourlyDraft, setHourlyDraft] = useState('100');
  const [savingSettings, setSavingSettings] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [domainResponse, settingsResponse] = await Promise.all([fetch('/api/domains', { cache: 'no-store' }), fetch('/api/deliverability', { cache: 'no-store' })]);
      if (!domainResponse.ok) throw new Error(await responseError(domainResponse));
      if (!settingsResponse.ok) throw new Error(await responseError(settingsResponse));
      const domainData = await domainResponse.json() as DomainResponse;
      const settingsData = await settingsResponse.json() as ProviderResponse;
      setDomains(domainData.domains);
      setSettings(settingsData.settings);
      setWarmupDraft(settingsData.settings.dailyLimits.join(', '));
      setHourlyDraft(String(settingsData.settings.hourlyLimit));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Impossible de charger les réglages.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const verifiedSenderCount = useMemo(() => domains.reduce((sum, domain) => sum + domain.senders.filter((sender) => sender.status === 'VERIFIED').length, 0), [domains]);
  const readyDomainCount = useMemo(() => domains.filter((domain) => domain.status === 'VERIFIED').length, [domains]);

  async function checkDomain(id: string) {
    setCheckId(id);
    try {
      const response = await fetch(`/api/domains/${id}/check`, { method: 'POST' });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json() as { domain: Domain };
      setDomains((current) => current.map((domain) => domain.id === id ? { ...body.domain, senders: domain.senders } : domain));
      toast.success(body.domain.status === 'VERIFIED' ? 'Domaine vérifié' : 'Contrôle DNS terminé', {
        description: body.domain.status === 'VERIFIED' ? 'Les enregistrements requis et la vérification du fournisseur sont valides.' : 'Consultez les enregistrements manquants ci-dessous puis relancez le contrôle.',
      });
      await load();
    } catch (error) {
      toast.error('Vérification impossible', { description: error instanceof Error ? error.message : 'Réessayez plus tard.' });
    } finally {
      setCheckId(null);
    }
  }

  async function deleteDomain(domain: Domain) {
    if (!window.confirm(`Supprimer ${domain.domain} ? Supprimez d’abord ses identités expéditeur pour éviter toute suppression accidentelle.`)) return;
    try {
      const response = await fetch(`/api/domains/${domain.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error(await responseError(response));
      toast.success('Domaine supprimé');
      await load();
    } catch (error) {
      toast.error('Suppression impossible', { description: error instanceof Error ? error.message : 'Réessayez.' });
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>, startWarmup = false) {
    event.preventDefault();
    const dailyLimits = warmupDraft.split(/[;,\s]+/).filter(Boolean).map(Number);
    const hourlyLimit = Number(hourlyDraft);
    if (dailyLimits.some((value) => !Number.isSafeInteger(value)) || !Number.isSafeInteger(hourlyLimit)) {
      toast.error('Saisissez des volumes entiers valides.');
      return;
    }
    setSavingSettings(true);
    try {
      const response = await fetch('/api/deliverability', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ warmupEnabled: settings?.warmupEnabled ?? true, dailyLimits, hourlyLimit, startWarmup }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const data = await response.json() as ProviderResponse;
      setSettings(data.settings);
      setWarmupDraft(data.settings.dailyLimits.join(', '));
      setHourlyDraft(String(data.settings.hourlyLimit));
      toast.success(startWarmup ? 'Warm-up démarré' : 'Réglages enregistrés', { description: 'Ces limites seront appliquées par la file d’envoi lorsqu’elle sera activée.' });
    } catch (error) {
      toast.error('Enregistrement impossible', { description: error instanceof Error ? error.message : 'Vérifiez les valeurs.' });
    } finally {
      setSavingSettings(false);
    }
  }

  async function toggleWarmup(enabled: boolean) {
    if (!settings) return;
    setSettings({ ...settings, warmupEnabled: enabled });
    try {
      const response = await fetch('/api/deliverability', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ warmupEnabled: enabled, dailyLimits: settings.dailyLimits, hourlyLimit: settings.hourlyLimit }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const data = await response.json() as ProviderResponse;
      setSettings(data.settings);
      toast.success(enabled ? 'Warm-up activé' : 'Warm-up désactivé');
    } catch (error) {
      setSettings(settings);
      toast.error('Modification impossible', { description: error instanceof Error ? error.message : 'Réessayez.' });
    }
  }

  async function saveSender(event: FormEvent<HTMLFormElement>, domain: Domain) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSavingSender(true);
    try {
      const response = await fetch(`/api/domains/${domain.id}/senders`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: data.get('displayName'), email: data.get('email'), replyTo: data.get('replyTo') || '' }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = await response.json() as { sender: Sender; messageSent: boolean; message: string };
      toast[result.messageSent ? 'success' : 'warning'](result.messageSent ? 'Confirmation envoyée' : 'Expéditeur créé sans e-mail', { description: result.message });
      setSenderDomainId(null);
      await load();
    } catch (error) {
      toast.error('Ajout impossible', { description: error instanceof Error ? error.message : 'Vérifiez les informations.' });
    } finally {
      setSavingSender(false);
    }
  }

  async function resend(sender: Sender) {
    setResendingId(sender.id);
    try {
      const response = await fetch(`/api/senders/${sender.id}/resend`, { method: 'POST' });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json();
      toast.success(body.message || 'Nouveau message envoyé.');
      await load();
    } catch (error) {
      toast.error('Renvoi impossible', { description: error instanceof Error ? error.message : 'Réessayez dans une minute.' });
    } finally {
      setResendingId(null);
    }
  }

  async function deleteSender(sender: Sender) {
    if (!window.confirm(`Supprimer l’identité expéditeur ${sender.email} ?`)) return;
    try {
      const response = await fetch(`/api/senders/${sender.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error(await responseError(response));
      toast.success('Identité supprimée');
      await load();
    } catch (error) {
      toast.error('Suppression impossible', { description: error instanceof Error ? error.message : 'Réessayez.' });
    }
  }

  if (loading && !settings) return <div className="domains-loading"><LoaderCircle className="spin" size={25} /><span>Chargement de votre configuration…</span></div>;

  return (
    <div className="domains-workspace">
      <div className="page-heading domains-heading">
        <div><span className="eyebrow"><span className="eyebrow-dot" /> CONFIGURATION D’ENVOI</span><h1>Domaines &amp; expéditeurs</h1><p>Vérifiez vos domaines propriétaires, alignez SPF, DKIM et DMARC, puis confirmez chaque adresse expéditeur.</p></div>
        <button className="button-primary" onClick={() => { setEditingDomain(null); setModal('create'); }}><Plus size={16} /> Ajouter un domaine</button>
      </div>

      {loadError && <div className="domains-error"><AlertTriangle size={18} /><span>{loadError}</span><button className="button-secondary button-small" onClick={() => void load()}>Réessayer</button></div>}

      <div className="domain-summary-grid">
        <div className="domain-summary-card"><span className="domain-summary-icon navy"><Globe2 size={18} /></span><span><strong>{readyDomainCount}</strong><small>Domaine{readyDomainCount === 1 ? '' : 's'} vérifié{readyDomainCount === 1 ? '' : 's'}</small></span><b>sur {domains.length}</b></div>
        <div className="domain-summary-card"><span className="domain-summary-icon teal"><Mail size={18} /></span><span><strong>{verifiedSenderCount}</strong><small>Expéditeur{verifiedSenderCount === 1 ? '' : 's'} confirmé{verifiedSenderCount === 1 ? '' : 's'}</small></span></div>
        <div className="domain-summary-card"><span className="domain-summary-icon gold"><ShieldCheck size={18} /></span><span><strong>{settings?.provider === 'ses' ? 'Amazon SES' : 'SMTP'}</strong><small>{settings?.providerConfigured ? 'Fournisseur configuré' : 'Configuration à terminer'}</small></span><i className={settings?.providerConfigured ? 'provider-dot provider-ok' : 'provider-dot provider-warn'} /></div>
      </div>

      <section className="provider-status-card">
        <div className="provider-status-main"><span className="provider-mark">{settings?.provider === 'ses' ? <Zap size={19} /> : <Send size={18} />}</span><div><strong>Fournisseur actif : {settings?.provider === 'ses' ? 'Amazon SES' : 'SMTP'}</strong><p>{settings?.provider === 'ses' ? `Région ${settings?.region || 'eu-west-1'} · configuration ${settings?.providerConfigured ? 'complète' : 'incomplète'}` : `SMTP · configuration ${settings?.providerConfigured ? 'complète' : 'incomplète'}`}</p></div></div>
        <span className={`provider-config-pill ${settings?.providerConfigured ? 'is-ready' : 'is-missing'}`}><span />{settings?.providerConfigured ? 'Prêt pour les confirmations' : 'À configurer dans les variables serveur'}</span>
        <p className="provider-guardrail"><ShieldAlert size={15} /> Cet écran n’envoie aucune campagne marketing. Seuls les e-mails de confirmation d’adresse sont autorisés, après vérification DNS du domaine.</p>
      </section>

      <section className="domains-section">
        <div className="section-heading-row"><div><span className="eyebrow">VOS DOMAINES</span><h2>Authentification &amp; identité</h2><p>Les domaines doivent vous appartenir et rester alignés avec le fournisseur actif.</p></div><button className="button-secondary button-small" onClick={() => void load()}><RefreshCw size={14} /> Actualiser</button></div>
        {domains.length === 0 ? <div className="domains-empty card-surface"><div className="domains-empty-icon"><Globe2 size={24} /></div><h3>Aucun domaine expéditeur configuré</h3><p>Ajoutez un domaine que vous contrôlez pour obtenir ses enregistrements DNS et vérifier SPF, DKIM et DMARC.</p><button className="button-primary" onClick={() => { setEditingDomain(null); setModal('create'); }}><Plus size={15} /> Ajouter mon premier domaine</button></div> : <div className="domain-list">
          {domains.map((domain) => {
            const meta = statusMeta[domain.status];
            const isExpanded = expandedId === domain.id;
            const verifiedSenders = domain.senders.filter((sender) => sender.status === 'VERIFIED');
            const requiredRecords = domain.records.filter((record) => record.required);
            const passingCount = requiredRecords.filter((record) => record.available && record.check?.ok).length;
            return <article className={`domain-card card-surface ${isExpanded ? 'domain-card-expanded' : ''}`} key={domain.id}>
              <div className="domain-card-head">
                <button className="domain-expand-button" onClick={() => setExpandedId(isExpanded ? null : domain.id)} aria-expanded={isExpanded}>
                  <span className="domain-globe"><Globe2 size={19} /></span><span className="domain-title-block"><strong>{domain.domain}</strong><small>{domain.provider === 'ses' ? 'Amazon SES · Easy DKIM' : 'SMTP · DKIM personnalisé'} · Suivi préparé : {domain.trackingDomain}</small></span><span className={`domain-status-pill ${meta.className}`}><i />{meta.label}</span><span className="domain-check-count">{passingCount}/{requiredRecords.length} DNS</span>{isExpanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
                </button>
                <div className="domain-head-actions"><button className="icon-button" title="Relancer le contrôle DNS" aria-label={`Vérifier ${domain.domain}`} onClick={() => void checkDomain(domain.id)} disabled={checkId === domain.id}>{checkId === domain.id ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}</button><button className="icon-button icon-danger" title="Supprimer le domaine" aria-label={`Supprimer ${domain.domain}`} onClick={() => void deleteDomain(domain)}><Trash2 size={15} /></button></div>
              </div>
              {isExpanded && <div className="domain-card-body">
                <div className="domain-detail-top"><div><strong>Configuration DNS requise</strong><span>{domain.lastCheckedAt ? `Dernier contrôle : ${formatDate(domain.lastCheckedAt)}` : 'Aucun contrôle DNS effectué pour le moment.'}</span></div><div className="domain-detail-actions">{domain.provider === 'smtp' && <button className="button-secondary button-small" onClick={() => { setEditingDomain(domain); setModal('edit'); }}><Pencil size={13} /> Modifier les enregistrements</button>}<button className="button-primary button-small" disabled={checkId === domain.id} onClick={() => void checkDomain(domain.id)}>{checkId === domain.id ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} Vérifier maintenant</button></div></div>
                {domain.provider === 'ses' && <div className="ses-health-strip"><span>SES : <strong>{domain.sesVerificationStatus || 'NON INTERROGÉ'}</strong></span><span>DKIM SES : <strong>{domain.sesDkimStatus || 'NON INTERROGÉ'}</strong></span><span>Envoi SES : <strong>{domain.verifiedForSending ? 'AUTORISÉ' : 'EN ATTENTE'}</strong></span></div>}
                <div className="dns-table-wrap"><table className="dns-table"><thead><tr><th>Usage</th><th>Type</th><th>Nom / hôte</th><th>Valeur attendue</th><th>État</th><th /></tr></thead><tbody>{domain.records.map((record) => <tr key={record.key} className={!record.required ? 'dns-optional-row' : ''}>
                  <td><span className={`dns-purpose dns-purpose-${record.purpose.toLowerCase()}`}>{record.purpose === 'TRACKING' ? 'Suivi' : record.purpose}</span>{!record.required && <small>Optionnel</small>}</td><td className="dns-type">{record.type}</td>
                  <td><code>{record.host || record.queryName || '—'}</code>{record.queryName && record.queryName !== record.host && <small className="dns-full-host">{record.queryName}</small>}</td>
                  <td><div className="dns-value-cell">{record.value ? <code className="dns-value">{record.value}</code> : <span className="dns-not-available">À fournir / activer</span>}{record.value && <button className="copy-dns" title="Copier la valeur DNS" onClick={() => void copyText(record.value)} aria-label={`Copier la valeur ${record.purpose}`}><Copy size={13} /></button>}</div>{record.hint && <small className="dns-hint">{record.hint}</small>}</td>
                  <td>{record.check?.ok ? <span className="dns-result dns-result-ok"><CheckCircle2 size={14} /> Conforme</span> : !record.available ? <span className="dns-result dns-result-muted"><CircleHelp size={14} /> À préparer</span> : record.check ? <span className="dns-result dns-result-warn"><AlertTriangle size={14} /> Manquant</span> : <span className="dns-result dns-result-muted"><Clock3 size={14} /> À vérifier</span>}</td>
                  <td>{record.check?.actual?.length ? <button className="actual-record-button" title={record.check.actual.join('\n')} onClick={() => void copyText(record.check!.actual.join('\n'))}><Copy size={13} /> DNS trouvé</button> : null}</td>
                </tr>)}</tbody></table></div>
                <div className="dns-guidance-grid"><div><strong><ShieldCheck size={15} /> Alignement SPF / DKIM / DMARC</strong><p>Ne créez qu’un seul SPF à la racine. Fusionnez l’include indiqué avec les mécanismes existants ; commencez DMARC en surveillance puis durcissez la politique après analyse.</p></div><div><strong><Activity size={15} /> Domaine de suivi</strong><p>Réservez <code>{domain.trackingDomain}</code> à l’usage des liens de campagne. La cible exacte sera fournie avec le service de suivi, lors de l’activation du suivi personnalisé ; ne configurez pas de CNAME deviné.</p></div></div>
                <div className="domain-senders-section"><div className="sender-section-heading"><div><h3>Identités expéditeur</h3><p>{verifiedSenders.length} adresse{verifiedSenders.length === 1 ? '' : 's'} confirmée{verifiedSenders.length === 1 ? '' : 's'} sur {domain.senders.length}</p></div><button className="button-secondary button-small" disabled={domain.status !== 'VERIFIED' || !settings?.providerConfigured} onClick={() => setSenderDomainId(senderDomainId === domain.id ? null : domain.id)}><Plus size={14} /> Ajouter une identité</button></div>
                  {domain.status !== 'VERIFIED' && <div className="sender-prerequisite"><AlertTriangle size={15} /> Le domaine doit être vérifié avant l’ajout d’une identité.</div>}
                  {domain.status === 'VERIFIED' && !settings?.providerConfigured && <div className="sender-prerequisite"><AlertTriangle size={15} /> Configurez le fournisseur d’envoi avant d’envoyer les e-mails de confirmation.</div>}
                  {domain.senders.length ? <div className="sender-list">{domain.senders.map((sender) => <div className="sender-row" key={sender.id}><span className={`sender-avatar ${sender.status === 'VERIFIED' ? 'sender-avatar-ok' : ''}`}><Mail size={16} /></span><div className="sender-row-main"><strong>{sender.displayName}</strong><span>{sender.email}{sender.replyTo ? ` · Réponse : ${sender.replyTo}` : ''}</span>{sender.status === 'PENDING_EMAIL' && <small>{sender.verificationExpiresAt ? `Lien envoyé · expire le ${formatDate(sender.verificationExpiresAt)}` : 'Lien expiré · renvoyez une confirmation'}</small>}</div><span className={`sender-status sender-status-${sender.status.toLowerCase()}`}><i />{sender.status === 'VERIFIED' ? 'Confirmé' : sender.status === 'DISABLED' ? 'Désactivé' : 'En attente'}</span>{sender.status === 'PENDING_EMAIL' && <button className="button-secondary button-small" onClick={() => void resend(sender)} disabled={resendingId === sender.id}>{resendingId === sender.id ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />} Renvoyer</button>}<button className="icon-button icon-danger" onClick={() => void deleteSender(sender)} aria-label={`Supprimer ${sender.email}`}><Trash2 size={14} /></button></div>)}</div> : <div className="sender-empty"><Mail size={16} /> Aucun expéditeur. Les adresses ajoutées doivent recevoir et confirmer un lien individuel.</div>}
                  {senderDomainId === domain.id && <form className="sender-add-form" onSubmit={(event) => void saveSender(event, domain)}><div className="sender-form-title"><strong>Nouvelle identité</strong><button type="button" className="icon-button" onClick={() => setSenderDomainId(null)} aria-label="Fermer"><X size={15} /></button></div><div className="sender-form-grid"><label>Nom affiché<input name="displayName" required maxLength={120} placeholder="Service client Assurialis" /></label><label>Adresse expéditeur<input name="email" required type="email" maxLength={320} placeholder={`contact@${domain.domain}`} /></label><label className="sender-reply-field">Répondre à <select name="replyTo" defaultValue=""><option value="">Même adresse que l’expéditeur</option>{verifiedSenders.map((item) => <option value={item.email} key={item.id}>{item.email}</option>)}</select><small>Seules les identités déjà confirmées sont proposées.</small></label></div><div className="sender-form-footer"><span><ShieldCheck size={14} /> L’adresse doit appartenir à {domain.domain} et recevoir le message de confirmation.</span><button className="button-primary button-small" type="submit" disabled={savingSender}>{savingSender ? <LoaderCircle size={14} className="spin" /> : <Send size={14} />} Envoyer le lien</button></div></form>}
                </div>
                {domain.status !== 'VERIFIED' && domain.provider === 'ses' && !settings?.providerConfigured && <div className="domain-config-notice"><AlertTriangle size={15} /> Les identifiants SES ne sont pas détectés ; configurez-les dans l’environnement puis relancez le contrôle pour créer les DKIM.</div>}
              </div>}
            </article>;
          })}
        </div>}
      </section>

      <section className="warmup-card card-surface">
        <div className="warmup-header"><span className="warmup-icon"><Activity size={18} /></span><div><span className="eyebrow">PRÉPARATION DES ENVOIS</span><h2>Warm-up &amp; plafonds de volume</h2><p>Définissez des paliers prudents avant l’activation de la file de campagnes.</p></div><label className="warmup-toggle"><input type="checkbox" checked={settings?.warmupEnabled ?? true} onChange={(event) => void toggleWarmup(event.target.checked)} /><span /> <b>{settings?.warmupEnabled ? 'Activé' : 'Désactivé'}</b></label></div>
        <form className="warmup-form" onSubmit={(event) => void saveSettings(event)}><label className="warmup-field warmup-field-wide">Plafond quotidien par jour de warm-up <input value={warmupDraft} onChange={(event) => setWarmupDraft(event.target.value)} placeholder="200, 500, 1000, 2000, 4000" /><small>3 à 14 paliers croissants ou égaux, séparés par des virgules. Valeur par défaut : {settings?.dailyLimits.length ? `${settings.dailyLimits[0]} à ${settings.dailyLimits[settings.dailyLimits.length - 1]} e-mails/jour` : '200 à 10 000 e-mails/jour'}.</small></label><label className="warmup-field">Plafond horaire<input type="number" min="1" max="50000" value={hourlyDraft} onChange={(event) => setHourlyDraft(event.target.value)} /><small>Le plafond horaire ne dépasse jamais le palier quotidien.</small></label><div className="warmup-form-actions"><button className="button-secondary button-small" type="submit" disabled={savingSettings}>{savingSettings ? <LoaderCircle size={13} className="spin" /> : <Settings2 size={14} />} Enregistrer</button>{settings && !settings.warmupStartedAt && settings.warmupEnabled && <button className="button-primary button-small" type="button" disabled={savingSettings} onClick={() => void saveSettings({ preventDefault: () => {} } as FormEvent<HTMLFormElement>, true)}><Zap size={14} /> Démarrer le warm-up</button>}</div></form>
        <div className="warmup-current"><span><Clock3 size={14} /> {settings?.activeLimits.started ? `Jour ${Number(settings.activeLimits.dayIndex ?? 0) + 1} du warm-up` : 'Warm-up non démarré'}</span><strong>{settings?.activeLimits.dailyLimit?.toLocaleString('fr-FR') ?? '—'} / jour</strong><strong>{settings?.activeLimits.hourlyLimit.toLocaleString('fr-FR') ?? '—'} / heure</strong></div>
        <div className="warmup-note"><CircleHelp size={14} /> Ces réglages sont enregistrés maintenant ; ils ne limitent aucun envoi de campagne tant que l’envoi de campagnes n’est pas activé.</div>
      </section>

      <div className="domains-footer-note"><ShieldCheck size={15} /><span>La vérification DNS atteste la configuration technique ; conservez les accès au domaine et utilisez uniquement des adresses que vous contrôlez.</span><a href="https://docs.aws.amazon.com/ses/latest/dg/verify-domain-procedure.html" target="_blank" rel="noreferrer"><ExternalLink size={13} /> Guide SES</a></div>

      {modal === 'create' && <DomainModal provider={settings?.provider ?? 'ses'} saving={saving} onClose={() => setModal(null)} onSubmit={async (payload) => {
        setSaving(true);
        try {
          const response = await fetch('/api/domains', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
          if (!response.ok) throw new Error(await responseError(response));
          const result = await response.json() as { domain: Domain; warning?: string };
          setModal(null);
          setExpandedId(result.domain.id);
          toast.success('Domaine ajouté', { description: result.warning || 'Les enregistrements DNS sont prêts à être contrôlés.' });
          await load();
          await checkDomain(result.domain.id);
        } catch (error) {
          toast.error('Ajout impossible', { description: error instanceof Error ? error.message : 'Vérifiez les informations.' });
        } finally { setSaving(false); }
      }} />}
      {modal === 'edit' && editingDomain && <EditDomainModal domain={editingDomain} saving={saving} onClose={() => setModal(null)} onSubmit={async (payload) => {
        setSaving(true);
        try {
          const response = await fetch(`/api/domains/${editingDomain.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
          if (!response.ok) throw new Error(await responseError(response));
          setModal(null);
          toast.success('Configuration enregistrée');
          await load();
          await checkDomain(editingDomain.id);
        } catch (error) {
          toast.error('Modification impossible', { description: error instanceof Error ? error.message : 'Vérifiez la configuration.' });
        } finally { setSaving(false); }
      }} />}
    </div>
  );
}

async function copyText(value: string) {
  try { await navigator.clipboard.writeText(value); toast.success('Copié dans le presse-papiers'); }
  catch { toast.error('Copie indisponible', { description: 'Sélectionnez et copiez la valeur manuellement.' }); }
}

function DomainModal({ provider, saving, onClose, onSubmit }: { provider: Provider; saving: boolean; onClose: () => void; onSubmit: (payload: Record<string, unknown>) => Promise<void> }) {
  const [dkimRows, setDkimRows] = useState<ManualDkim[]>([{ host: '', type: 'CNAME', value: '' }]);
  const [domainError, setDomainError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    let domain: string;
    try { domain = normalizeDomainName(String(data.get('domain') || '')); }
    catch (error) { setDomainError(error instanceof Error ? error.message : 'Domaine invalide.'); return; }
    const logo = String(data.get('bimiLogoUrl') || '').trim();
    const vmc = String(data.get('bimiVmcUrl') || '').trim();
    if ((logo && !logo.startsWith('https://')) || (vmc && !vmc.startsWith('https://'))) { setDomainError('Les liens BIMI doivent commencer par https://.'); return; }
    const payload: Record<string, unknown> = { domain, ownedConfirmed: data.get('ownedConfirmed') === 'on' };
    const trackingDomain = String(data.get('trackingDomain') || '').trim();
    if (trackingDomain) payload.trackingDomain = trackingDomain;
    if (logo) payload.bimiLogoUrl = logo;
    if (vmc) payload.bimiVmcUrl = vmc;
    if (provider === 'smtp') payload.manualDkimRecords = dkimRows;
    await onSubmit(payload);
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}><section className="modal-card domain-modal"><header className="modal-header"><div><span className="eyebrow">NOUVEAU DOMAINE</span><h2>Ajouter un domaine expéditeur</h2><p>Ajoutez uniquement un domaine que vous possédez et pouvez modifier dans son DNS.</p></div><button className="modal-close" onClick={onClose} aria-label="Fermer"><X size={17} /></button></header><form className="domain-form" onSubmit={(event) => void submit(event)}><label className="form-field">Domaine racine<input name="domain" required maxLength={253} placeholder="assurialis.fr" autoFocus /><small>Sans https://, chemin ni adresse e-mail.</small></label><label className="form-field">Sous-domaine de suivi (facultatif)<input name="trackingDomain" maxLength={253} placeholder="track.assurialis.fr" /><small>La cible DNS sera fournie quand le suivi de campagne sera activé.</small></label>{provider === 'smtp' && <div className="manual-dkim-editor"><div className="manual-dkim-header"><strong>DKIM fourni par votre prestataire SMTP</strong><button className="button-secondary button-small" type="button" onClick={() => setDkimRows((rows) => [...rows, { host: '', type: 'CNAME', value: '' }])}><Plus size={13} /> Ajouter une ligne</button></div>{dkimRows.map((row, index) => <div className="manual-dkim-row" key={index}><input aria-label={`Hôte DKIM ${index + 1}`} placeholder="selector._domainkey" value={row.host} onChange={(event) => setDkimRows((rows) => rows.map((item, rowIndex) => rowIndex === index ? { ...item, host: event.target.value } : item))} required /><select aria-label={`Type DKIM ${index + 1}`} value={row.type} onChange={(event) => setDkimRows((rows) => rows.map((item, rowIndex) => rowIndex === index ? { ...item, type: event.target.value as 'TXT' | 'CNAME' } : item))}><option value="CNAME">CNAME</option><option value="TXT">TXT</option></select><input aria-label={`Valeur DKIM ${index + 1}`} placeholder={row.type === 'CNAME' ? 'selector.dkim.provider.net' : 'v=DKIM1; k=rsa; p=…'} value={row.value} onChange={(event) => setDkimRows((rows) => rows.map((item, rowIndex) => rowIndex === index ? { ...item, value: event.target.value } : item))} required /><button className="icon-button icon-danger" type="button" onClick={() => setDkimRows((rows) => rows.filter((_, rowIndex) => rowIndex !== index))} disabled={dkimRows.length <= 1} aria-label="Supprimer la ligne"><Trash2 size={14} /></button></div>)}<small>Vous pouvez saisir un hôte relatif (selector._domainkey) ou complet. Copiez exactement les valeurs du fournisseur.</small></div>}
          <div className="bimi-fields"><strong>BIMI (facultatif)</strong><div><input name="bimiLogoUrl" type="url" placeholder="https://…/logo.svg" /><input name="bimiVmcUrl" type="url" placeholder="https://…/certificat.pem" /></div><small>Utilisez un logo SVG Tiny PS conforme ; un VMC peut être requis par les fournisseurs de messagerie.</small></div>
          <label className="domain-ownership-check"><input type="checkbox" name="ownedConfirmed" required /><span>Je confirme que je possède ou contrôle <strong>ce domaine</strong> et que je suis autorisé à modifier ses DNS.</span></label>{domainError && <div className="form-error"><AlertTriangle size={14} /> {domainError}</div>}<div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose} disabled={saving}>Annuler</button><button type="submit" className="button-primary" disabled={saving}>{saving ? <LoaderCircle size={14} className="spin" /> : <Plus size={14} />} Ajouter le domaine</button></div></form></section></div>;
}

function EditDomainModal({ domain, saving, onClose, onSubmit }: { domain: Domain; saving: boolean; onClose: () => void; onSubmit: (payload: Record<string, unknown>) => Promise<void> }) {
  const [rows, setRows] = useState<ManualDkim[]>(domain.manualDkimRecords?.length ? domain.manualDkimRecords : [{ host: '', type: 'CNAME', value: '' }]);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const logo = String(data.get('bimiLogoUrl') || '').trim();
    const vmc = String(data.get('bimiVmcUrl') || '').trim();
    if ((logo && !logo.startsWith('https://')) || (vmc && !vmc.startsWith('https://'))) { setError('Les liens BIMI doivent commencer par https://.'); return; }
    await onSubmit({ manualDkimRecords: rows, bimiLogoUrl: logo || null, bimiVmcUrl: vmc || null });
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}><section className="modal-card domain-modal"><header className="modal-header"><div><span className="eyebrow">{domain.domain}</span><h2>Modifier les enregistrements</h2><p>Mettez à jour les valeurs reçues de votre fournisseur SMTP. La dernière vérification DNS est conservée jusqu’au prochain contrôle.</p></div><button className="modal-close" onClick={onClose} aria-label="Fermer"><X size={17} /></button></header><form className="domain-form" onSubmit={(event) => void submit(event)}><div className="manual-dkim-editor"><div className="manual-dkim-header"><strong>Enregistrements DKIM</strong><button className="button-secondary button-small" type="button" onClick={() => setRows((items) => [...items, { host: '', type: 'CNAME', value: '' }])}><Plus size={13} /> Ajouter une ligne</button></div>{rows.map((row, index) => <div className="manual-dkim-row" key={index}><input aria-label={`Hôte DKIM ${index + 1}`} placeholder="selector._domainkey" value={row.host} onChange={(event) => setRows((items) => items.map((item, i) => i === index ? { ...item, host: event.target.value } : item))} required /><select aria-label={`Type DKIM ${index + 1}`} value={row.type} onChange={(event) => setRows((items) => items.map((item, i) => i === index ? { ...item, type: event.target.value as 'TXT' | 'CNAME' } : item))}><option value="CNAME">CNAME</option><option value="TXT">TXT</option></select><input aria-label={`Valeur DKIM ${index + 1}`} placeholder="Valeur exacte fournie par le prestataire" value={row.value} onChange={(event) => setRows((items) => items.map((item, i) => i === index ? { ...item, value: event.target.value } : item))} required /><button className="icon-button icon-danger" type="button" onClick={() => setRows((items) => items.filter((_, i) => i !== index))} disabled={rows.length <= 1} aria-label="Supprimer la ligne"><Trash2 size={14} /></button></div>)}<small>Les hôtes saisis sans suffixe seront rattachés à {domain.domain}.</small></div><div className="bimi-fields"><strong>BIMI (facultatif)</strong><div><input name="bimiLogoUrl" type="url" defaultValue={domain.bimiLogoUrl || ''} placeholder="https://…/logo.svg" /><input name="bimiVmcUrl" type="url" defaultValue={domain.bimiVmcUrl || ''} placeholder="https://…/certificat.pem" /></div></div>{error && <div className="form-error"><AlertTriangle size={14} /> {error}</div>}<div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose} disabled={saving}>Annuler</button><button type="submit" className="button-primary" disabled={saving}>{saving ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />} Enregistrer et vérifier</button></div></form></section></div>;
}
