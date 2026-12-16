'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LoaderCircle,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { SafeSmtpAccount, SmtpPreset, SmtpPresetKey } from '@/lib/email/smtp-accounts';

type EnvStatus = {
  provider: string;
  host: string | null;
  port: number | null;
  user: string | null;
  fromEmail: string | null;
  allowedFrom: string[];
  passwordSet: boolean;
  smtpReady: boolean;
  isConsumer: boolean;
  appUrl: string | null;
  appUrlReady: boolean;
  qstashConfigured: boolean;
  webhookConfigured: boolean;
  blobConfigured: boolean;
  spfInclude: string | null;
};

type SettingsResponse = {
  envStatus: EnvStatus;
  accounts: SafeSmtpAccount[];
  presets: SmtpPreset[];
  error?: string;
};

type AccountForm = {
  label: string;
  providerPreset: SmtpPresetKey;
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  dailyLimit: number;
  isDefault: boolean;
  isEnabled: boolean;
};

function defaultForm(preset?: SmtpPreset): AccountForm {
  return {
    label: preset?.key === 'gmail' ? 'Gmail secondaire' : preset?.label || 'Nouveau compte SMTP',
    providerPreset: preset?.key ?? 'gmail',
    host: preset?.host ?? 'smtp.gmail.com',
    port: preset?.port ?? 465,
    username: '',
    password: '',
    fromEmail: '',
    fromName: 'Assurialis',
    replyTo: '',
    dailyLimit: preset?.dailyLimit ?? 400,
    isDefault: false,
    isEnabled: true,
  };
}

function formatDate(value: string | null) {
  if (!value) return 'Jamais testé';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

export function SettingsWorkspace() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AccountForm>(defaultForm());
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingEnv, setTestingEnv] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [quickAccount, setQuickAccount] = useState('env');
  const [quickTo, setQuickTo] = useState('');
  const [quickSubject, setQuickSubject] = useState('');
  const [quickBody, setQuickBody] = useState('');
  const [quickSending, setQuickSending] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/settings/smtp', { cache: 'no-store' });
      const payload = (await res.json().catch(() => ({}))) as SettingsResponse;
      setData(payload);
      if (payload.envStatus?.fromEmail && !testTo) {
        setTestTo(payload.envStatus.fromEmail);
      }
    } catch {
      toast.error('Impossible de charger les paramètres SMTP.');
    } finally {
      setLoading(false);
    }
  }, [testTo]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreate(presetKey: SmtpPresetKey = 'gmail') {
    const preset = data?.presets.find((p) => p.key === presetKey);
    setEditingId(null);
    setForm(defaultForm(preset));
    setModalOpen(true);
  }

  function openEdit(account: SafeSmtpAccount) {
    setEditingId(account.id);
    setForm({
      label: account.label,
      providerPreset: (account.providerPreset as SmtpPresetKey) || 'custom',
      host: account.host,
      port: account.port,
      username: account.username,
      password: '',
      fromEmail: account.fromEmail,
      fromName: account.fromName,
      replyTo: account.replyTo ?? '',
      dailyLimit: account.dailyLimit,
      isDefault: account.isDefault,
      isEnabled: account.isEnabled,
    });
    setModalOpen(true);
  }

  function applyPreset(presetKey: SmtpPresetKey) {
    const preset = data?.presets.find((p) => p.key === presetKey);
    setForm((curr) => ({
      ...curr,
      providerPreset: presetKey,
      host: preset?.host ?? curr.host,
      port: preset?.port ?? curr.port,
      dailyLimit: preset?.dailyLimit ?? curr.dailyLimit,
    }));
  }

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = editingId
        ? {
            label: form.label,
            providerPreset: form.providerPreset,
            host: form.host,
            port: Number(form.port),
            username: form.username,
            ...(form.password.trim() ? { password: form.password.replace(/\s+/g, '') } : {}),
            fromEmail: form.fromEmail,
            fromName: form.fromName,
            replyTo: form.replyTo,
            dailyLimit: Number(form.dailyLimit),
            isDefault: form.isDefault,
            isEnabled: form.isEnabled,
          }
        : {
            ...form,
            port: Number(form.port),
            dailyLimit: Number(form.dailyLimit),
            password: form.providerPreset === 'gmail' || form.providerPreset === 'workspace'
              ? form.password.replace(/\s+/g, '')
              : form.password,
          };
      const res = await fetch(editingId ? `/api/settings/smtp/${editingId}` : '/api/settings/smtp', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Enregistrement impossible.');
      toast.success(editingId ? 'Compte SMTP mis à jour.' : 'Nouveau compte SMTP enregistré.');
      setModalOpen(false);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  }

  async function deleteAccount(account: SafeSmtpAccount) {
    if (!window.confirm(`Supprimer le compte d’envoi ${account.fromEmail} ? Les campagnes associées resteront conservées.`)) return;
    try {
      const res = await fetch(`/api/settings/smtp/${account.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Suppression impossible.');
      toast.success('Compte SMTP supprimé.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erreur lors de la suppression.');
    }
  }

  async function testAccount(account: SafeSmtpAccount) {
    const recipient = window.prompt('Envoyer l’e-mail de test vers :', testTo || account.fromEmail);
    if (!recipient) return;
    setTestingId(account.id);
    try {
      const res = await fetch(`/api/settings/smtp/${account.id}/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: recipient.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Le test SMTP a échoué.');
      toast.success(json.message || 'E-mail de test envoyé.');
      await load();
    } catch (error) {
      toast.error('Échec du test SMTP', { description: error instanceof Error ? error.message : 'Vérifiez vos identifiants.' });
      await load();
    } finally {
      setTestingId(null);
    }
  }

  async function testEnvSmtp() {
    if (!testTo.trim()) {
      toast.error('Indiquez une adresse e-mail de destination pour le test.');
      return;
    }
    setTestingEnv(true);
    try {
      const res = await fetch('/api/settings/smtp/test-env', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: testTo.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Le test SMTP serveur a échoué.');
      toast.success(json.message || 'Test SMTP réussi.');
    } catch (error) {
      toast.error('Échec du test SMTP serveur', { description: error instanceof Error ? error.message : 'Vérifiez les variables Vercel.' });
    } finally {
      setTestingEnv(false);
    }
  }

  async function sendQuickMail(event: FormEvent) {
    event.preventDefault();
    setQuickSending(true);
    try {
      const res = await fetch('/api/settings/smtp/quick-send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accountId: quickAccount, to: quickTo, subject: quickSubject, bodyText: quickBody }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Envoi impossible.');
      toast.success(`E-mail envoyé depuis ${json.from} vers ${json.to} !`);
      setQuickTo('');
      setQuickSubject('');
      setQuickBody('');
    } catch (error) {
      toast.error('Envoi rapide échoué', { description: error instanceof Error ? error.message : 'Vérifiez le compte sélectionné.' });
    } finally {
      setQuickSending(false);
    }
  }

  const env = data?.envStatus;
  const activePreset = data?.presets.find((p) => p.key === form.providerPreset);
  const enabledDbAccounts = (data?.accounts ?? []).filter((a) => a.isEnabled);
  const envExtraCap = env?.smtpReady && !enabledDbAccounts.some((a) => a.fromEmail === env.fromEmail) ? 400 : 0;
  const totalCapacity = enabledDbAccounts.reduce((sum, a) => sum + a.dailyLimit, 0) + envExtraCap;

  return (
    <motion.div
      className="page-wrap settings-page"
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow text-teal"><span className="eyebrow-dot" /> COMPTES D’ENVOI · SANS DOMAINE REQUIS</div>
          <h1>Envoyez plus d’e-mails en toute simplicité.</h1>
          <p>Connectez plusieurs boîtes Gmail, Outlook, Yahoo ou Brevo — l’application répartit automatiquement vos campagnes. Capacité totale estimée : <strong>{totalCapacity.toLocaleString('fr-FR')} e-mails / jour</strong>.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button-secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'campaign-spin' : ''} /> Actualiser
          </button>
          <button type="button" className="button-primary" onClick={() => openCreate('gmail')}>
            <Plus size={15} /> Ajouter un e-mail d’envoi
          </button>
        </div>
      </div>

      {/* Security & Deliverability Note */}
      <div className="settings-advisory">
        <ShieldCheck size={17} />
        <div>
          <strong>Aucun domaine requis — Multi-expéditeurs chiffrés AES-256-GCM.</strong>
          <p>
            Ajoutez simplement vos adresses <strong>Gmail</strong>, <strong>Outlook/Hotmail</strong>, <strong>Yahoo</strong> ou <strong>Brevo</strong> avec leur mot de passe d’application.
            Les mots de passe sont chiffrés avec <code>AUTH_SECRET</code> et ne sont jamais renvoyés au navigateur.
            En ajoutant plusieurs comptes (ex. 3 boîtes Gmail à 400/j), vos campagnes tournent automatiquement pour envoyer jusqu’à <strong>1 200+ e-mails / jour</strong> sans aucun domaine personnalisé.
          </p>
        </div>
      </div>

      {/* Quick Send 1-to-1 Card */}
      <section className="card-surface settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">ENVOI RAPIDE IMMÉDIAT</span>
            <h2>Envoyer un e-mail maintenant</h2>
            <p>Envoyez un devis, un suivi ou un test directement depuis n’importe quel compte actif.</p>
          </div>
          <Send size={18} />
        </div>
        <form className="settings-form" onSubmit={(e) => void sendQuickMail(e)}>
          <div className="settings-form-grid">
            <div className="form-field">
              <label htmlFor="qs-from">Compte expéditeur</label>
              <select id="qs-from" value={quickAccount} onChange={(e) => setQuickAccount(e.target.value)}>
                {env?.smtpReady && <option value="env">{env.fromEmail} (Principal serveur)</option>}
                {enabledDbAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.fromEmail} · {a.label}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="qs-to">Destinataire</label>
              <input id="qs-to" type="email" required value={quickTo} onChange={(e) => setQuickTo(e.target.value)} placeholder="client@exemple.fr" />
            </div>
          </div>
          <div className="form-field">
            <label htmlFor="qs-subject">Objet</label>
            <input id="qs-subject" required value={quickSubject} onChange={(e) => setQuickSubject(e.target.value)} placeholder="Ex. Votre proposition d’assurance Assurialis" />
          </div>
          <div className="form-field">
            <label htmlFor="qs-body">Message</label>
            <textarea id="qs-body" required rows={4} style={{ height: 'auto', padding: 12 }} value={quickBody} onChange={(e) => setQuickBody(e.target.value)} placeholder="Bonjour,&#10;&#10;Suite à notre échange..." />
          </div>
          <div>
            <button type="submit" className="button-primary" disabled={quickSending}>
              {quickSending ? <LoaderCircle size={15} className="campaign-spin" /> : <Send size={15} />}
              Envoyer maintenant
            </button>
          </div>
        </form>
      </section>

      {/* Server Environment SMTP Card */}
      <section className="card-surface settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">COMPTE SERVEUR PRINCIPAL (VERCEL)</span>
            <h2>Variables d’environnement actives</h2>
            <p>Les secrets sont protégés côté serveur et ne sont jamais affichés.</p>
          </div>
          <Server size={18} />
        </div>

        <div className="settings-env-grid">
          <EnvPill label="Fournisseur" value={env ? env.provider.toUpperCase() : '—'} ok={env?.provider === 'smtp'} />
          <EnvPill label="Serveur SMTP" value={env?.host ? `${env.host}:${env.port ?? ''}` : 'Non configuré'} ok={Boolean(env?.host)} />
          <EnvPill label="Expéditeur principal" value={env?.fromEmail || 'Non configuré'} ok={Boolean(env?.fromEmail)} />
          <EnvPill label="Mot de passe SMTP" value={env?.passwordSet ? 'Configuré · protégé' : 'Manquant'} ok={Boolean(env?.passwordSet)} />
          <EnvPill label="APP_URL HTTPS" value={env?.appUrlReady ? 'Configuré' : 'À définir'} ok={Boolean(env?.appUrlReady)} />
          <EnvPill label="File QStash (optionnel)" value={env?.qstashConfigured ? 'Active' : 'Envoi direct immédiat'} ok optional />
          <EnvPill label="Webhook rebonds" value={env?.webhookConfigured ? 'Protégé' : 'Optionnel / recommandé'} ok={Boolean(env?.webhookConfigured)} optional />
          <EnvPill label="Vercel Blob imports" value={env?.blobConfigured ? 'Prêt' : 'Manquant (gros imports)'} ok={Boolean(env?.blobConfigured)} optional />
        </div>

        {env?.smtpReady && (
          <div className="settings-env-test">
            <div className="settings-env-test-input">
              <label htmlFor="env-test-to">Tester l’envoi réel depuis <strong>{env.fromEmail}</strong></label>
              <input
                id="env-test-to"
                type="email"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="destinataire@exemple.fr"
              />
            </div>
            <button type="button" className="button-primary" onClick={() => void testEnvSmtp()} disabled={testingEnv}>
              {testingEnv ? <LoaderCircle size={14} className="campaign-spin" /> : <Send size={14} />} Envoyer un e-mail de test
            </button>
          </div>
        )}
      </section>

      {/* Multiple SMTP Accounts */}
      <section className="card-surface settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">MULTI-EXPÉDITEURS</span>
            <h2>Autres adresses d’envoi ({data?.accounts.length ?? 0})</h2>
            <p>Ajoutez plusieurs boîtes Gmail, Workspace, OVH ou relais SMTP. Chaque campagne peut utiliser l’expéditeur de votre choix.</p>
          </div>
          <Mail size={18} />
        </div>

        {data?.error && (
          <div className="campaign-error-banner">
            <AlertTriangle size={15} />
            <span>{data.error}</span>
          </div>
        )}

        {loading && !data ? (
          <div className="campaign-loading"><LoaderCircle size={17} className="campaign-spin" /> Chargement des comptes…</div>
        ) : data && data.accounts.length > 0 ? (
          <div className="settings-accounts-list">
            {data.accounts.map((account) => (
              <article key={account.id} className={`settings-account-row ${account.isEnabled ? '' : 'account-disabled'}`}>
                <div className="settings-account-icon"><Mail size={18} /></div>
                <div className="settings-account-body">
                  <div className="settings-account-title">
                    <strong>{account.fromName} · {account.fromEmail}</strong>
                    {account.isDefault && <span className="account-badge badge-default"><Star size={10} /> Par défaut</span>}
                    {account.isConsumer && <span className="account-badge badge-warn">Boîte perso</span>}
                    {!account.isEnabled && <span className="account-badge badge-off">Désactivé</span>}
                  </div>
                  <p>
                    <b>{account.label}</b> · {account.host}:{account.port} · Plafond <strong>{account.dailyLimit.toLocaleString('fr-FR')}</strong>/jour
                  </p>
                  <small className={account.lastTestError ? 'test-err' : account.lastTestedAt ? 'test-ok' : ''}>
                    {account.lastTestError
                      ? `Dernier test en échec (${formatDate(account.lastTestedAt)}) : ${account.lastTestError}`
                      : account.lastTestedAt
                        ? `Test réussi le ${formatDate(account.lastTestedAt)}`
                        : 'Pas encore testé'}
                  </small>
                </div>
                <div className="settings-account-actions">
                  <button type="button" className="button-secondary" onClick={() => void testAccount(account)} disabled={testingId === account.id}>
                    {testingId === account.id ? <LoaderCircle size={13} className="campaign-spin" /> : <Send size={13} />} Tester
                  </button>
                  <button type="button" className="row-action" onClick={() => openEdit(account)} title="Modifier" aria-label="Modifier">
                    <Pencil size={15} />
                  </button>
                  <button type="button" className="row-action" onClick={() => void deleteAccount(account)} title="Supprimer" aria-label="Supprimer">
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="settings-empty">
            <KeyRound size={26} />
            <h3>Aucun compte SMTP supplémentaire enregistré</h3>
            <p>Votre compte principal Vercel (<strong>{env?.fromEmail || 'non défini'}</strong>) est prêt. Cliquez ci-dessous pour ajouter d’autres adresses d’envoi (Gmail, Workspace, Brevo, OVH…).</p>
            <div className="settings-preset-chips">
              <button type="button" className="button-secondary" onClick={() => openCreate('gmail')}>+ Gmail</button>
              <button type="button" className="button-secondary" onClick={() => openCreate('workspace')}>+ Workspace</button>
              <button type="button" className="button-secondary" onClick={() => openCreate('brevo')}>+ Brevo</button>
              <button type="button" className="button-secondary" onClick={() => openCreate('ovh')}>+ OVH</button>
            </div>
          </div>
        )}
      </section>

      {/* Modal Add / Edit SMTP Account */}
      {modalOpen && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label={editingId ? 'Modifier le compte SMTP' : 'Ajouter un compte SMTP'}>
          <div className="dialog-card settings-modal">
            <div className="dialog-head">
              <div>
                <span className="eyebrow text-teal">COMPTE D’ENVOI SMTP</span>
                <h2>{editingId ? 'Modifier le compte' : 'Ajouter une adresse d’envoi'}</h2>
              </div>
              <button type="button" className="icon-button" onClick={() => setModalOpen(false)} aria-label="Fermer"><X size={16} /></button>
            </div>

            <form onSubmit={(e) => void saveAccount(e)} className="settings-form">
              <div className="settings-preset-row">
                {(data?.presets ?? []).map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    className={`preset-pill ${form.providerPreset === preset.key ? 'active' : ''}`}
                    onClick={() => applyPreset(preset.key)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {activePreset && <p className="settings-preset-note">{activePreset.note}</p>}

              <div className="settings-form-grid">
                <div className="form-field">
                  <label htmlFor="smtp-label">Nom interne</label>
                  <input id="smtp-label" required maxLength={100} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ex. Gmail Commercial" />
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-from-name">Nom d’affichage (From)</label>
                  <input id="smtp-from-name" required maxLength={120} value={form.fromName} onChange={(e) => setForm({ ...form, fromName: e.target.value })} placeholder="Assurialis" />
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-from-email">Adresse d’expédition (From)</label>
                  <input id="smtp-from-email" type="email" required value={form.fromEmail} onChange={(e) => setForm({ ...form, fromEmail: e.target.value, username: form.username || e.target.value })} placeholder="equipe@assurialis.fr" />
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-reply-to">Adresse de réponse (optionnel)</label>
                  <input id="smtp-reply-to" type="email" value={form.replyTo} onChange={(e) => setForm({ ...form, replyTo: e.target.value })} placeholder="contact@assurialis.fr" />
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-host">Serveur SMTP (hôte)</label>
                  <input id="smtp-host" required value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} placeholder="smtp.gmail.com" />
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-port">Port</label>
                  <select id="smtp-port" value={form.port} onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}>
                    <option value={465}>465 (SSL / TLS implicite)</option>
                    <option value={587}>587 (STARTTLS)</option>
                    <option value={2525}>2525 (Alternative STARTTLS)</option>
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-username">Identifiant SMTP (login)</label>
                  <input id="smtp-username" required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="votre-email@gmail.com" />
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-password">{editingId ? 'Nouveau mot de passe (laisser vide = inchangé)' : 'Mot de passe / Mot de passe d’application'}</label>
                  <input
                    id="smtp-password"
                    type="password"
                    required={!editingId}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder={editingId ? '••••••••••••' : '16 caractères (Google) ou clé SMTP'}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="smtp-daily-limit">Plafond quotidien (e-mails/jour)</label>
                  <input id="smtp-daily-limit" type="number" min={1} max={100000} required value={form.dailyLimit} onChange={(e) => setForm({ ...form, dailyLimit: Number(e.target.value) })} />
                </div>
                <div className="form-field settings-checkbox-group">
                  <label><input type="checkbox" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} /> Compte actif</label>
                  <label><input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} /> Expéditeur par défaut</label>
                </div>
              </div>

              <div className="dialog-actions">
                <button type="button" className="button-secondary" onClick={() => setModalOpen(false)}>Annuler</button>
                <button type="submit" className="button-primary" disabled={saving}>
                  {saving ? <LoaderCircle size={14} className="campaign-spin" /> : <CheckCircle2 size={14} />}
                  {editingId ? 'Enregistrer' : 'Ajouter le compte'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </motion.div>
  );
}

function EnvPill({ label, value, ok, optional = false }: { label: string; value: string; ok: boolean; optional?: boolean }) {
  return (
    <div className={`env-pill ${ok ? 'env-ok' : optional ? 'env-opt' : 'env-miss'}`}>
      <div className="env-pill-top">
        <span>{label}</span>
        {ok ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
      </div>
      <strong>{value}</strong>
    </div>
  );
}
