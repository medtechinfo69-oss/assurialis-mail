'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  Activity,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  LoaderCircle,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Trash2,
  Workflow,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { AUTOMATION_TRIGGER_LABELS, buildEmbedSnippet, type AutomationPreset } from '@/lib/automations';

type WorkflowItem = {
  id: string;
  name: string;
  description: string;
  trigger: string;
  enabled: boolean;
  delayHours: number;
  threshold: number;
  subject: string;
  bodyText: string;
  listId: string | null;
  totalRuns: number;
  lastRunAt: string | null;
};

type FormItem = {
  id: string;
  slug: string;
  title: string;
  description: string;
  buttonLabel: string;
  consentText: string;
  successMessage: string;
  listId: string | null;
  enabled: boolean;
  submissionsCount: number;
  createdAt: string;
};

type ActivityItem = {
  id: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
};

type ListOption = { id: string; name: string };
type Tab = 'workflows' | 'forms' | 'activity';

function formatDate(value: string | null) {
  if (!value) return 'Jamais';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}

export function AutomationsWorkspace() {
  const [tab, setTab] = useState<Tab>('workflows');
  const [loading, setLoading] = useState(true);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [presets, setPresets] = useState<AutomationPreset[]>([]);
  const [lists, setLists] = useState<ListOption[]>([]);
  const [forms, setForms] = useState<FormItem[]>([]);
  const [logs, setLogs] = useState<ActivityItem[]>([]);
  const [origin, setOrigin] = useState('https://assurialis-mail.vercel.app');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [embedFormId, setEmbedFormId] = useState<string | null>(null);

  const [wfForm, setWfForm] = useState({
    name: '',
    trigger: 'CONTACT_CREATED',
    delayHours: 0,
    threshold: 70,
    subject: '',
    bodyText: '',
    listId: '',
  });
  const [signupForm, setSignupForm] = useState({
    slug: 'devis-assurance',
    title: 'Recevez nos conseils assurance',
    description: 'Guides pratiques auto, habitation et santé — sans spam.',
    buttonLabel: 'Je m’inscris',
    consentText: 'J’accepte de recevoir les conseils et offres d’Assurialis par e-mail (désinscription à tout moment).',
    listId: '',
  });

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(window.location.origin);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wfRes, formRes, logRes] = await Promise.all([
        fetch('/api/automations', { cache: 'no-store' }),
        fetch('/api/forms', { cache: 'no-store' }),
        fetch('/api/activity', { cache: 'no-store' }),
      ]);
      const wfData = await wfRes.json().catch(() => ({}));
      const formData = await formRes.json().catch(() => ({}));
      const logData = await logRes.json().catch(() => ({}));
      setWorkflows(Array.isArray(wfData.workflows) ? wfData.workflows : []);
      setPresets(Array.isArray(wfData.presets) ? wfData.presets : []);
      setLists(Array.isArray(wfData.lists) ? wfData.lists : []);
      setForms(Array.isArray(formData.forms) ? formData.forms : []);
      setLogs(Array.isArray(logData.logs) ? logData.logs : []);
    } catch {
      toast.error('Impossible de charger les automatisations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadAll(); }, [loadAll]);

  async function addPreset(preset: AutomationPreset) {
    setBusyId(preset.key);
    try {
      const res = await fetch('/api/automations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: preset.name,
          description: preset.description,
          trigger: preset.trigger,
          enabled: false,
          delayHours: preset.delayHours,
          threshold: preset.threshold,
          subject: preset.subject,
          bodyText: preset.bodyText,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Création impossible.');
      toast.success(`Scénario « ${preset.name} » ajouté (en pause).`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de création.');
    } finally {
      setBusyId(null);
    }
  }

  async function createWorkflow(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    try {
      const res = await fetch('/api/automations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: wfForm.name,
          trigger: wfForm.trigger,
          delayHours: Number(wfForm.delayHours),
          threshold: Number(wfForm.threshold),
          subject: wfForm.subject,
          bodyText: wfForm.bodyText,
          listId: wfForm.listId || null,
          enabled: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Création impossible.');
      toast.success('Automatisation créée.');
      setWfForm({ name: '', trigger: 'CONTACT_CREATED', delayHours: 0, threshold: 70, subject: '', bodyText: '', listId: '' });
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de création.');
    } finally {
      setCreating(false);
    }
  }

  async function toggleWorkflow(item: WorkflowItem) {
    setBusyId(item.id);
    try {
      const res = await fetch(`/api/automations/${item.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: !item.enabled }),
      });
      if (!res.ok) throw new Error('Mise à jour impossible.');
      toast.success(!item.enabled ? 'Scénario activé.' : 'Scénario mis en pause.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteWorkflow(id: string) {
    setBusyId(id);
    try {
      await fetch(`/api/automations/${id}`, { method: 'DELETE' });
      toast.success('Scénario supprimé.');
      await loadAll();
    } finally {
      setBusyId(null);
    }
  }

  async function createForm(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    try {
      const res = await fetch('/api/forms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...signupForm, listId: signupForm.listId || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Création impossible.');
      toast.success('Formulaire RGPD publié.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setCreating(false);
    }
  }

  async function deleteForm(id: string) {
    setBusyId(id);
    try {
      await fetch(`/api/forms/${id}`, { method: 'DELETE' });
      toast.success('Formulaire supprimé.');
      await loadAll();
    } finally {
      setBusyId(null);
    }
  }

  function copyText(value: string, label: string) {
    void navigator.clipboard.writeText(value);
    toast.success(`${label} copié dans le presse-papiers.`);
  }

  return (
    <motion.div
      className="page-wrap auto-page"
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow text-teal"><span className="eyebrow-dot" /> PHASE 7 · AUTOMATISATIONS & FORMULAIRES</div>
          <h1>Scénarios automatisés, capture RGPD & audit.</h1>
          <p>Orchestrez vos relances, publiez des formulaires d’inscription hébergés et suivez toute l’activité de votre compte.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button-secondary" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'campaign-spin' : ''} /> Actualiser
          </button>
        </div>
      </div>

      <div className="auto-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'workflows'} className={`auto-tab ${tab === 'workflows' ? 'is-active' : ''}`} onClick={() => setTab('workflows')}>
          <Workflow size={16} /> Automatisations ({workflows.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'forms'} className={`auto-tab ${tab === 'forms' ? 'is-active' : ''}`} onClick={() => setTab('forms')}>
          <FileText size={16} /> Formulaires RGPD ({forms.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'activity'} className={`auto-tab ${tab === 'activity' ? 'is-active' : ''}`} onClick={() => setTab('activity')}>
          <Activity size={16} /> Journal d’activité ({logs.length})
        </button>
      </div>

      {tab === 'workflows' && (
        <div className="auto-grid">
          <div className="card-surface auto-card">
            <h2>Vos scénarios actifs & en pause</h2>
            {workflows.length === 0 ? (
              <div className="smtp-empty">
                <Zap size={24} />
                <p>Aucun scénario créé pour le moment. Utilisez un modèle prêt à l’emploi à droite ou créez le vôtre ci-dessous.</p>
              </div>
            ) : (
              workflows.map((wf) => (
                <div key={wf.id} className={`auto-item ${wf.enabled ? 'is-on' : ''}`}>
                  <div className="auto-item-head">
                    <div>
                      <strong>{wf.name}</strong>
                      <div className="settings-badges" style={{ marginTop: 6 }}>
                        <span className={`pill ${wf.enabled ? 'pill-green' : 'pill-neutral'}`}>
                          {wf.enabled ? 'Actif' : 'En pause'}
                        </span>
                        <span className="pill pill-info">{AUTOMATION_TRIGGER_LABELS[wf.trigger] ?? wf.trigger}</span>
                      </div>
                    </div>
                    <div className="smtp-account-actions">
                      <button type="button" className="button-secondary" disabled={busyId === wf.id} onClick={() => void toggleWorkflow(wf)}>
                        {wf.enabled ? <PauseCircle size={15} /> : <PlayCircle size={15} />}
                        {wf.enabled ? 'Mettre en pause' : 'Activer'}
                      </button>
                      <button type="button" className="icon-btn-danger" aria-label="Supprimer" onClick={() => void deleteWorkflow(wf.id)}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  <p className="auto-item-meta">Objet : <strong>{wf.subject}</strong> · Délai : {wf.delayHours}h · Exécutions : {wf.totalRuns} · Dernière : {formatDate(wf.lastRunAt)}</p>
                </div>
              ))
            )}

            <h2 style={{ marginTop: 12 }}>Créer un scénario personnalisé</h2>
            <form className="settings-form" onSubmit={(e) => void createWorkflow(e)}>
              <div className="settings-form-grid">
                <div className="form-field">
                  <label htmlFor="wf-name">Nom du scénario</label>
                  <input id="wf-name" required value={wfForm.name} onChange={(e) => setWfForm((p) => ({ ...p, name: e.target.value }))} placeholder="Ex. Relance devis auto" />
                </div>
                <div className="form-field">
                  <label htmlFor="wf-trigger">Déclencheur</label>
                  <select id="wf-trigger" value={wfForm.trigger} onChange={(e) => setWfForm((p) => ({ ...p, trigger: e.target.value }))}>
                    {Object.entries(AUTOMATION_TRIGGER_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="wf-delay">Délai (heures)</label>
                  <input id="wf-delay" type="number" min={0} max={8760} value={wfForm.delayHours} onChange={(e) => setWfForm((p) => ({ ...p, delayHours: Number(e.target.value) }))} />
                </div>
                <div className="form-field">
                  <label htmlFor="wf-threshold">Seuil de score (0–100)</label>
                  <input id="wf-threshold" type="number" min={0} max={100} value={wfForm.threshold} onChange={(e) => setWfForm((p) => ({ ...p, threshold: Number(e.target.value) }))} />
                </div>
              </div>
              <div className="form-field">
                <label htmlFor="wf-subject">Objet de l’e-mail</label>
                <input id="wf-subject" required value={wfForm.subject} onChange={(e) => setWfForm((p) => ({ ...p, subject: e.target.value }))} placeholder="Bonjour {{prenom}}, votre devis est prêt" />
              </div>
              <div className="form-field">
                <label htmlFor="wf-body">Message (variables : {'{{prenom}}'}, {'{{nom}}'}, {'{{email}}'})</label>
                <textarea id="wf-body" required rows={4} style={{ height: 'auto', padding: 11 }} value={wfForm.bodyText} onChange={(e) => setWfForm((p) => ({ ...p, bodyText: e.target.value }))} />
              </div>
              <button type="submit" className="button-primary" disabled={creating}>
                {creating ? <LoaderCircle size={15} className="campaign-spin" /> : <Plus size={15} />}
                Ajouter ce scénario
              </button>
            </form>
          </div>

          <div className="card-surface auto-card">
            <h2>Modèles recommandés (Assurialis)</h2>
            <p className="muted-copy">Ajoutez un scénario en un clic puis personnalisez-le avant de l’activer.</p>
            {presets.map((preset) => (
              <div key={preset.key} className="auto-preset">
                <strong>{preset.name}</strong>
                <p>{preset.description}</p>
                <button type="button" className="button-secondary" disabled={busyId === preset.key} onClick={() => void addPreset(preset)}>
                  <Plus size={15} /> Utiliser ce modèle
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'forms' && (
        <div className="auto-grid">
          <div className="card-surface auto-card">
            <h2>Formulaires de capture publiés</h2>
            {forms.length === 0 ? (
              <div className="smtp-empty">
                <FileText size={24} />
                <p>Créez votre premier formulaire RGPD à droite pour collecter des leads avec consentement traçable.</p>
              </div>
            ) : (
              forms.map((form) => {
                const publicUrl = `${origin}/forms/${form.slug}`;
                const embed = buildEmbedSnippet(origin, form);
                return (
                  <div key={form.id} className="auto-item is-on">
                    <div className="auto-item-head">
                      <div>
                        <strong>{form.title}</strong>
                        <p className="auto-item-meta">URL : <code>/forms/{form.slug}</code> · {form.submissionsCount} inscription(s)</p>
                      </div>
                      <div className="smtp-account-actions">
                        <Link href={`/forms/${form.slug}`} target="_blank" className="button-secondary">
                          <ExternalLink size={14} /> Ouvrir
                        </Link>
                        <button type="button" className="button-secondary" onClick={() => setEmbedFormId(embedFormId === form.id ? null : form.id)}>
                          <Code2 size={14} /> Intégrer
                        </button>
                        <button type="button" className="icon-btn-danger" aria-label="Supprimer" onClick={() => void deleteForm(form.id)}>
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="button-ghost" onClick={() => copyText(publicUrl, 'Lien public')}>
                        <Copy size={14} /> Copier le lien public
                      </button>
                    </div>
                    {embedFormId === form.id && (
                      <div className="embed-box">
                        <pre><code>{embed}</code></pre>
                        <button type="button" className="button-secondary" style={{ marginTop: 8 }} onClick={() => copyText(embed, 'Code HTML')}>
                          <Copy size={14} /> Copier le code HTML
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <form className="card-surface auto-card" onSubmit={(e) => void createForm(e)}>
            <h2>Nouveau formulaire RGPD</h2>
            <div className="form-field">
              <label htmlFor="f-slug">Identifiant d’URL (slug)</label>
              <input id="f-slug" required value={signupForm.slug} onChange={(e) => setSignupForm((p) => ({ ...p, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') }))} placeholder="devis-auto" />
            </div>
            <div className="form-field">
              <label htmlFor="f-title">Titre public</label>
              <input id="f-title" required value={signupForm.title} onChange={(e) => setSignupForm((p) => ({ ...p, title: e.target.value }))} />
            </div>
            <div className="form-field">
              <label htmlFor="f-desc">Sous-titre</label>
              <input id="f-desc" value={signupForm.description} onChange={(e) => setSignupForm((p) => ({ ...p, description: e.target.value }))} />
            </div>
            <div className="form-field">
              <label htmlFor="f-btn">Texte du bouton</label>
              <input id="f-btn" required value={signupForm.buttonLabel} onChange={(e) => setSignupForm((p) => ({ ...p, buttonLabel: e.target.value }))} />
            </div>
            <div className="form-field">
              <label htmlFor="f-list">Liste de destination (optionnelle)</label>
              <select id="f-list" value={signupForm.listId} onChange={(e) => setSignupForm((p) => ({ ...p, listId: e.target.value }))}>
                <option value="">Aucune liste spécifique</option>
                {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="f-consent">Texte de consentement RGPD</label>
              <textarea id="f-consent" required rows={3} style={{ height: 'auto', padding: 11 }} value={signupForm.consentText} onChange={(e) => setSignupForm((p) => ({ ...p, consentText: e.target.value }))} />
            </div>
            <button type="submit" className="button-primary" disabled={creating}>
              {creating ? <LoaderCircle size={15} className="campaign-spin" /> : <CheckCircle2 size={15} />}
              Publier le formulaire
            </button>
          </form>
        </div>
      )}

      {tab === 'activity' && (
        <div className="card-surface auto-card">
          <h2>Journal d’audit & sécurité (80 derniers événements)</h2>
          {logs.length === 0 ? (
            <div className="smtp-empty"><p>Aucune activité enregistrée pour l’instant.</p></div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Acteur</th>
                    <th>Action</th>
                    <th>Entité</th>
                    <th>Référence</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td>{formatDate(log.createdAt)}</td>
                      <td>{log.actor}</td>
                      <td><span className="pill pill-info">{log.action}</span></td>
                      <td>{log.entity}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{log.entityId ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
