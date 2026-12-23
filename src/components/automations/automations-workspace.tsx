'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { useLive } from '@/components/live/live-provider';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  LoaderCircle,
  Mail,
  PauseCircle,
  Pencil,
  Play,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AUTOMATION_TRIGGER_INFO,
  AUTOMATION_TRIGGER_LABELS,
  buildEmbedSnippet,
  formatDelayLabel,
  renderAutomationText,
  type AutomationPreset,
  type AutomationTrigger,
} from '@/lib/automations';
import type { EmailTemplateBlock } from '@/lib/email/templates';
import { renderCampaignEmail } from '@/lib/email/campaign-render';

type WorkflowItem = {
  id: string;
  name: string;
  description: string;
  trigger: AutomationTrigger;
  enabled: boolean;
  delayHours: number;
  threshold: number;
  subject: string;
  preheader: string;
  bodyText: string;
  content: EmailTemplateBlock[] | null;
  listId: string | null;
  totalRuns: number;
  lastRunAt: string | null;
  matchingCount: number;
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

type SubmissionItem = {
  id: string;
  email: string;
  prenom: string;
  nom: string;
  contactId: string | null;
  createdAt: string;
};

type PreviewContact = {
  id: string;
  email: string;
  prenom: string;
  nom: string;
  engagementScore: number;
  consentSource: string | null;
  createdAt: string;
};

type ActivityItem = {
  id: string;
  actor: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
};

type ListOption = { id: string; name: string };
type SmtpInfo = { ready: boolean; fromEmail: string | null; label: string | null };
type Tab = 'workflows' | 'forms' | 'activity';

type WorkflowDraft = {
  id: string | null;
  name: string;
  description: string;
  trigger: AutomationTrigger;
  delayHours: number;
  threshold: number;
  subject: string;
  preheader: string;
  bodyText: string;
  content: EmailTemplateBlock[];
  listId: string;
  enabled: boolean;
};

type FormDraft = {
  id: string | null;
  slug: string;
  title: string;
  description: string;
  buttonLabel: string;
  consentText: string;
  successMessage: string;
  listId: string;
  enabled: boolean;
};

const EMPTY_WF: WorkflowDraft = {
  id: null,
  name: '',
  description: '',
  trigger: 'CONTACT_CREATED',
  delayHours: 0,
  threshold: 70,
  subject: 'Bienvenue chez Assurialis, {{prenom}}',
  preheader: 'Votre accompagnement Assurialis commence ici.',
  bodyText:
    'Bonjour {{prenom}},\n\nMerci pour votre confiance. Notre équipe reste à votre écoute pour vous conseiller sur vos garanties auto, habitation et santé.\n\nÀ très bientôt,\nAssurialis — L’assurance en toute confiance.',
  content: [
    { id: 'auto-welcome-title', type: 'heading', text: 'Bienvenue chez Assurialis, {{prenom}}' },
    { id: 'auto-welcome-body', type: 'paragraph', text: 'Bonjour {{prenom}},\n\nMerci pour votre confiance. Notre équipe reste à votre écoute pour vous conseiller sur vos garanties auto, habitation et santé.\n\nÀ très bientôt,\nAssurialis — L’assurance en toute confiance.' },
  ],
  listId: '',
  enabled: false,
};

const EMPTY_FORM: FormDraft = {
  id: null,
  slug: 'devis-assurance',
  title: 'Recevez nos conseils assurance',
  description: 'Guides pratiques auto, habitation et santé — sans spam.',
  buttonLabel: 'Je m’inscris',
  consentText:
    'J’accepte de recevoir les conseils et offres d’Assurialis par e-mail (désinscription à tout moment).',
  successMessage: 'Merci, votre inscription a bien été enregistrée.',
  listId: '',
  enabled: true,
};

const SAMPLE_PREVIEW = { prenom: 'Camille', nom: 'Martin', email: 'camille.martin@exemple.fr' };

const DELAY_QUICK_PICKS = [
  { label: 'Immédiat', hours: 0 },
  { label: '24 h', hours: 24 },
  { label: '48 h', hours: 48 },
  { label: '7 j', hours: 168 },
  { label: '30 j', hours: 720 },
  { label: '90 j', hours: 2160 },
];

const ENTITY_FILTERS = [
  { key: 'ALL', label: 'Tout' },
  { key: 'AutomationWorkflow', label: 'Automatisations' },
  { key: 'SignupForm', label: 'Formulaires' },
  { key: 'Campaign', label: 'Campagnes' },
  { key: 'Contact', label: 'Contacts' },
  { key: 'EmailTemplate', label: 'Modèles' },
  { key: 'SmtpAccount', label: 'SMTP' },
];

function formatDate(value: string | null) {
  if (!value) return 'Jamais';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

function summarizeMetadata(meta?: Record<string, unknown> | null): string {
  if (!meta || typeof meta !== 'object') return '—';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(meta)) {
    if (v === null || v === undefined || v === '') continue;
    const text = typeof v === 'object' ? JSON.stringify(v) : String(v);
    parts.push(`${k}: ${text}`);
  }
  return parts.length ? parts.slice(0, 3).join(' · ') : '—';
}

export function AutomationsWorkspace() {
  const [tab, setTab] = useState<Tab>('workflows');
  const [loading, setLoading] = useState(true);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const [presets, setPresets] = useState<AutomationPreset[]>([]);
  const [lists, setLists] = useState<ListOption[]>([]);
  const [smtp, setSmtp] = useState<SmtpInfo>({ ready: false, fromEmail: null, label: null });
  const [forms, setForms] = useState<FormItem[]>([]);
  const [logs, setLogs] = useState<ActivityItem[]>([]);
  const [origin, setOrigin] = useState('https://assurialis-mail.vercel.app');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Workflow Editor Modal
  const [wfModalOpen, setWfModalOpen] = useState(false);
  const [wfDraft, setWfDraft] = useState<WorkflowDraft>(EMPTY_WF);
  const [uploadingImageId, setUploadingImageId] = useState<string | null>(null);

  // Audience Preview Modal
  const [previewWf, setPreviewWf] = useState<WorkflowItem | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewContacts, setPreviewContacts] = useState<PreviewContact[]>([]);
  const [previewTotal, setPreviewTotal] = useState(0);
  const [previewRule, setPreviewRule] = useState('');

  // Run / Test Modal
  const [runModal, setRunModal] = useState<{ wf: WorkflowItem; mode: 'test' | 'send' } | null>(null);
  const [testEmail, setTestEmail] = useState('');
  const [maxRecipients, setMaxRecipients] = useState(25);
  const [running, setRunning] = useState(false);

  // Form Editor Modal
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [formDraft, setFormDraft] = useState<FormDraft>(EMPTY_FORM);
  const [formPreviewTab, setFormPreviewTab] = useState<'form' | 'success'>('form');
  const [embedFormId, setEmbedFormId] = useState<string | null>(null);

  // Submissions Drawer Modal
  const [subsForm, setSubsForm] = useState<FormItem | null>(null);
  const [subsLoading, setSubsLoading] = useState(false);
  const [subsRows, setSubsRows] = useState<SubmissionItem[]>([]);

  // Activity Log Filters
  const [logEntity, setLogEntity] = useState('ALL');
  const [logSearch, setLogSearch] = useState('');

  useEffect(() => {
    const anyModal = wfModalOpen || Boolean(previewWf) || Boolean(runModal) || formModalOpen || Boolean(subsForm);
    if (!anyModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWfModalOpen(false);
        setPreviewWf(null);
        setRunModal(null);
        setFormModalOpen(false);
        setSubsForm(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wfModalOpen, previewWf, runModal, formModalOpen, subsForm]);

  useEffect(() => {
    if (typeof window !== 'undefined') setOrigin(window.location.origin);
  }, []);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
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
      if (wfData.smtp) {
        setSmtp(wfData.smtp);
        if (wfData.smtp.fromEmail && !testEmail) setTestEmail(wfData.smtp.fromEmail);
      }
      setForms(Array.isArray(formData.forms) ? formData.forms : []);
      setLogs(Array.isArray(logData.logs) ? logData.logs : []);
    } catch {
      if (!silent) toast.error('Impossible de charger les automatisations.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [testEmail]);

  const { live } = useLive();
  const prevLiveSigRef = useRef<string | null>(null);
  const liveSig = live
    ? `${live.automations.totalRuns}|${live.automations.totalSubmissions}|${live.automations.active}|${live.automations.formsActive}|${live.recentActivity[0]?.id ?? ''}`
    : '';
  useEffect(() => {
    if (!liveSig) return;
    if (prevLiveSigRef.current === null) {
      prevLiveSigRef.current = liveSig;
      return;
    }
    if (prevLiveSigRef.current !== liveSig) {
      prevLiveSigRef.current = liveSig;
      void loadAll(true);
    }
  }, [liveSig, loadAll]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadFilteredLogs = useCallback(async (entity: string, search: string) => {
    const params = new URLSearchParams();
    if (entity && entity !== 'ALL') params.set('entity', entity);
    if (search.trim()) params.set('search', search.trim());
    const res = await fetch(`/api/activity?${params.toString()}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(data.logs)) setLogs(data.logs);
  }, []);

  const kpis = useMemo(() => {
    const activeWf = workflows.filter((w) => w.enabled).length;
    const totalEligible = workflows.reduce((acc, w) => acc + (w.matchingCount ?? 0), 0);
    const totalRuns = workflows.reduce((acc, w) => acc + (w.totalRuns ?? 0), 0);
    const totalSubs = forms.reduce((acc, f) => acc + (f.submissionsCount ?? 0), 0);
    return { activeWf, totalWf: workflows.length, totalEligible, totalRuns, totalSubs };
  }, [workflows, forms]);

  function listName(listId: string | null) {
    if (!listId) return 'Tous les contacts actifs';
    return lists.find((l) => l.id === listId)?.name ?? 'Liste supprimée';
  }

  function openNewWorkflow(preset?: AutomationPreset) {
    if (preset) {
      setWfDraft({
        id: null,
        name: preset.name,
        description: preset.description,
        trigger: preset.trigger,
        delayHours: preset.delayHours,
        threshold: preset.threshold,
        subject: preset.subject,
        preheader: '',
        bodyText: preset.bodyText,
        content: [{ id: `preset-${preset.key}`, type: 'paragraph', text: preset.bodyText }],
        listId: '',
        enabled: false,
      });
    } else {
      setWfDraft(EMPTY_WF);
    }
    setWfModalOpen(true);
  }

  function openEditWorkflow(wf: WorkflowItem) {
    setWfDraft({
      id: wf.id,
      name: wf.name,
      description: wf.description ?? '',
      trigger: wf.trigger,
      delayHours: wf.delayHours,
      threshold: wf.threshold,
      subject: wf.subject,
      preheader: wf.preheader ?? '',
      bodyText: wf.bodyText,
      content: Array.isArray(wf.content) && wf.content.length ? wf.content : [{ id: 'legacy-body', type: 'paragraph', text: wf.bodyText }],
      listId: wf.listId ?? '',
      enabled: wf.enabled,
    });
    setWfModalOpen(true);
  }

  function updateWorkflowBlock(index: number, patch: Record<string, unknown>) {
    setWfDraft((current) => {
      const content = current.content.map((block, blockIndex) => blockIndex === index ? { ...block, ...patch } as EmailTemplateBlock : block);
      const bodyText = content.map((block) => 'text' in block ? block.text : block.type === 'html' ? block.html.replace(/<[^>]*>/g, ' ') : '').filter(Boolean).join('\n\n');
      return { ...current, content, bodyText: bodyText || current.bodyText };
    });
  }

  function renderAutomationColor(index: number, key: 'color' | 'bgColor' | 'textColor', value: string, label: string) {
    const swatches = ['#0b2a5b', '#0fa3b1', '#42536a', '#17835d', '#d97706', '#b42335', '#ffffff', '#edf2f6'];
    return <div className="automation-color-picker"><label>{label}<input aria-label={label} type="color" value={value} onChange={(event) => updateWorkflowBlock(index, { [key]: event.target.value })} /></label><code>{value.toUpperCase()}</code><div className="automation-color-swatches" role="group" aria-label={`Couleurs prédéfinies · ${label}`}>{swatches.map((swatch) => <button key={swatch} type="button" title={swatch} aria-label={`${label} ${swatch}`} style={{ backgroundColor: swatch }} onClick={() => updateWorkflowBlock(index, { [key]: swatch })} />)}</div></div>;
  }

  function addWorkflowBlock(type: 'heading' | 'paragraph' | 'button' | 'image' | 'divider' | 'brand' | 'footer' | 'html') {
    const id = `auto-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const block: EmailTemplateBlock = type === 'heading' ? { id, type, text: 'Votre titre' }
      : type === 'paragraph' ? { id, type, text: 'Votre message personnalisé' }
        : type === 'button' ? { id, type, text: 'En savoir plus', url: 'https://example.com' }
          : type === 'image' ? { id, type, url: '', alt: '' }
            : type === 'brand' ? { id, type, text: 'ASSURIALIS' }
              : type === 'footer' ? { id, type, text: 'Assurialis · L’assurance en toute confiance.' }
                : type === 'html' ? { id, type, html: '<p>Votre contenu HTML sécurisé</p>' }
                  : { id, type };
    setWfDraft((current) => ({ ...current, content: [...current.content, block] }));
  }

  async function uploadWorkflowImage(index: number, file: File) {
    const block = wfDraft.content[index];
    if (!block || block.type !== 'image') return;
    setUploadingImageId(block.id);
    try {
      const form = new FormData();
      form.append('image', file);
      const response = await fetch('/api/campaign-assets/upload', { method: 'POST', body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Téléversement de l’image impossible.');
      updateWorkflowBlock(index, { url: payload.url, alt: payload.alt || file.name });
      toast.success('Image ajoutée au scénario.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Téléversement impossible.');
    } finally {
      setUploadingImageId(null);
    }
  }

  async function saveWorkflow(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: wfDraft.name,
        description: wfDraft.description,
        trigger: wfDraft.trigger,
        delayHours: Number(wfDraft.delayHours),
        threshold: Number(wfDraft.threshold),
        subject: wfDraft.subject,
        preheader: wfDraft.preheader,
        bodyText: wfDraft.bodyText,
        content: wfDraft.content,
        listId: wfDraft.listId || null,
        enabled: wfDraft.enabled,
      };
      const url = wfDraft.id ? `/api/automations/${wfDraft.id}` : '/api/automations';
      const method = wfDraft.id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Enregistrement impossible.');
      toast.success(wfDraft.id ? 'Scénario mis à jour.' : 'Scénario créé.');
      setWfModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur d’enregistrement.');
    } finally {
      setSaving(false);
    }
  }

  async function addPresetDirect(preset: AutomationPreset) {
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
      toast.success(`Modèle « ${preset.name} » ajouté (en pause).`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de création.');
    } finally {
      setBusyId(null);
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

  async function deleteWorkflow(wf: WorkflowItem) {
    if (!window.confirm(`Supprimer définitivement le scénario « ${wf.name} » ?`)) return;
    setBusyId(wf.id);
    try {
      const res = await fetch(`/api/automations/${wf.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Scénario supprimé.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusyId(null);
    }
  }

  async function openAudiencePreview(wf: WorkflowItem) {
    setPreviewWf(wf);
    setPreviewLoading(true);
    setPreviewContacts([]);
    try {
      const res = await fetch(`/api/automations/${wf.id}/preview`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Chargement impossible.');
      setPreviewContacts(Array.isArray(data.contacts) ? data.contacts : []);
      setPreviewTotal(Number(data.total ?? 0));
      setPreviewRule(String(data.ruleSummary ?? ''));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur de prévisualisation.');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function executeRun() {
    if (!runModal) return;
    setRunning(true);
    try {
      const res = await fetch(`/api/automations/${runModal.wf.id}/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: runModal.mode,
          ...(runModal.mode === 'test' ? { testEmail } : { maxRecipients }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Exécution échouée.');
      }
      if (runModal.mode === 'test') {
        toast.success(`E-mail de test envoyé à ${data.recipient}`, {
          description: `Via ${data.via}`,
        });
      } else if (data.sent === 0) {
        toast.info('Aucun contact éligible actuellement pour ce déclencheur.');
      } else {
        toast.success(`${data.sent} e-mail(s) envoyé(s) avec succès`, {
          description: `${data.failed ? `${data.failed} échec(s) · ` : ''}Via ${data.via}`,
        });
      }
      setRunModal(null);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur d’envoi.');
    } finally {
      setRunning(false);
    }
  }

  function openNewForm() {
    setFormDraft({
      ...EMPTY_FORM,
      slug: `devis-${Math.random().toString(36).slice(2, 6)}`,
    });
    setFormPreviewTab('form');
    setFormModalOpen(true);
  }

  function openEditForm(form: FormItem) {
    setFormDraft({
      id: form.id,
      slug: form.slug,
      title: form.title,
      description: form.description ?? '',
      buttonLabel: form.buttonLabel,
      consentText: form.consentText,
      successMessage: form.successMessage,
      listId: form.listId ?? '',
      enabled: form.enabled,
    });
    setFormPreviewTab('form');
    setFormModalOpen(true);
  }

  async function saveForm(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = {
        slug: formDraft.slug,
        title: formDraft.title,
        description: formDraft.description,
        buttonLabel: formDraft.buttonLabel,
        consentText: formDraft.consentText,
        successMessage: formDraft.successMessage,
        listId: formDraft.listId || null,
        enabled: formDraft.enabled,
      };
      const url = formDraft.id ? `/api/forms/${formDraft.id}` : '/api/forms';
      const method = formDraft.id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Enregistrement impossible.');
      toast.success(formDraft.id ? 'Formulaire mis à jour.' : 'Formulaire RGPD publié.');
      setFormModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleForm(form: FormItem) {
    setBusyId(form.id);
    try {
      const res = await fetch(`/api/forms/${form.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: !form.enabled }),
      });
      if (!res.ok) throw new Error('Mise à jour impossible.');
      toast.success(!form.enabled ? 'Formulaire réactivé.' : 'Formulaire mis en pause.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteForm(form: FormItem) {
    if (!window.confirm(`Supprimer le formulaire « ${form.title} » et son historique d’inscriptions ?`)) return;
    setBusyId(form.id);
    try {
      const res = await fetch(`/api/forms/${form.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Formulaire supprimé.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusyId(null);
    }
  }

  async function openSubmissions(form: FormItem) {
    setSubsForm(form);
    setSubsLoading(true);
    setSubsRows([]);
    try {
      const res = await fetch(`/api/forms/${form.id}/submissions`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Chargement impossible.');
      setSubsRows(Array.isArray(data.submissions) ? data.submissions : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSubsLoading(false);
    }
  }

  function copyText(value: string, label: string) {
    void navigator.clipboard.writeText(value);
    toast.success(`${label} copié dans le presse-papiers.`);
  }

  const draftTriggerInfo = AUTOMATION_TRIGGER_INFO[wfDraft.trigger];

  return (
    <motion.div
      className="page-wrap auto-page"
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow text-teal">
            <span className="eyebrow-dot" /> AUTOMATISATIONS &amp; FORMULAIRES RGPD
          </div>
          <h1>Relances automatisées, formulaires &amp; journal en direct.</h1>
          <p>
            Créez, modifiez, prévisualisez et exécutez vos scénarios e-mail réels sur votre base active, et publiez des formulaires de capture RGPD connectés à votre SMTP.
          </p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button-secondary" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'campaign-spin' : ''} /> Actualiser
          </button>
          {tab === 'forms' ? (
            <button type="button" className="button-primary" onClick={openNewForm}>
              <Plus size={15} /> Nouveau formulaire
            </button>
          ) : (
            <button type="button" className="button-primary" onClick={() => openNewWorkflow()}>
              <Plus size={15} /> Nouveau scénario
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="auto-kpi-grid">
        <div className="card-surface auto-kpi">
          <span>Scénarios actifs</span>
          <strong>
            {kpis.activeWf} <small>/ {kpis.totalWf}</small>
          </strong>
        </div>
        <div className="card-surface auto-kpi">
          <span>Contacts éligibles (live)</span>
          <strong>{kpis.totalEligible.toLocaleString('fr-FR')}</strong>
        </div>
        <div className="card-surface auto-kpi">
          <span>Envois exécutés</span>
          <strong>{kpis.totalRuns.toLocaleString('fr-FR')}</strong>
        </div>
        <div className="card-surface auto-kpi">
          <span>Inscriptions RGPD</span>
          <strong>{kpis.totalSubs.toLocaleString('fr-FR')}</strong>
        </div>
      </div>

      {/* Live SMTP Status Bar */}
      <div className={`auto-smtp-banner ${smtp.ready ? 'is-ready' : 'is-missing'}`}>
        {smtp.ready ? (
          <>
            <CheckCircle2 size={16} />
            <span>
              Moteur SMTP prêt : les tests, exécutions et e-mails de bienvenue partent en réel depuis{' '}
              <strong>{smtp.fromEmail}</strong> ({smtp.label}).
            </span>
          </>
        ) : (
          <>
            <AlertCircle size={16} />
            <span>
              Aucun compte SMTP actif. Configurez votre expéditeur dans{' '}
              <Link href="/settings">Paramètres</Link> pour envoyer vos automatisations.
            </span>
          </>
        )}
      </div>

      {/* Tabs */}
      <div className="auto-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'workflows'}
          className={`auto-tab ${tab === 'workflows' ? 'is-active' : ''}`}
          onClick={() => setTab('workflows')}
        >
          <Workflow size={16} /> Scénarios ({workflows.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'forms'}
          className={`auto-tab ${tab === 'forms' ? 'is-active' : ''}`}
          onClick={() => setTab('forms')}
        >
          <FileText size={16} /> Formulaires RGPD ({forms.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'activity'}
          className={`auto-tab ${tab === 'activity' ? 'is-active' : ''}`}
          onClick={() => setTab('activity')}
        >
          <Activity size={16} /> Journal d’activité ({logs.length})
        </button>
      </div>

      {/* TAB 1: WORKFLOWS */}
      {tab === 'workflows' && (
        <>
          <div className="auto-steps-bar">
            <div>
              <strong>1. Choisissez le déclencheur</strong>
              <span>Bienvenue, ouvert sans clic, lead chaud, échéance ou inactivité</span>
            </div>
            <div>
              <strong>2. Éditez le message &amp; la cible</strong>
              <span>Variables {'{{prenom}}'}, {'{{nom}}'}, aperçu en direct &amp; liste dédiée</span>
            </div>
            <div>
              <strong>3. Testez &amp; exécutez en réel</strong>
              <span>Envoyez un test, inspectez les contacts éligibles ou lancez l’envoi</span>
            </div>
          </div>

          <div className="auto-grid">
            <div className="card-surface auto-card">
              <div className="auto-section-head">
                <h2>Vos scénarios</h2>
                <button type="button" className="button-secondary" onClick={() => openNewWorkflow()}>
                  <Plus size={14} /> Créer
                </button>
              </div>

              {workflows.length === 0 ? (
                <div className="smtp-empty">
                  <Zap size={24} />
                  <p>
                    Aucun scénario créé pour le moment. Cliquez sur <strong>« Personnaliser »</strong> dans les modèles recommandés à droite pour démarrer en 10 secondes.
                  </p>
                </div>
              ) : (
                workflows.map((wf) => {
                  const info = AUTOMATION_TRIGGER_INFO[wf.trigger];
                  return (
                    <article key={wf.id} className={`auto-pro-card ${wf.enabled ? 'is-on' : ''}`}>
                      <div className="auto-item-head">
                        <div className="auto-item-title-block">
                          <strong>{wf.name}</strong>
                          <div className="settings-badges">
                            <span className={`pill ${wf.enabled ? 'pill-green' : 'pill-neutral'}`}>
                              {wf.enabled ? 'Actif' : 'En pause'}
                            </span>
                            <span className="pill pill-info">{info?.label ?? wf.trigger}</span>
                            <span className="pill pill-neutral">{listName(wf.listId)}</span>
                          </div>
                        </div>
                        <div className="smtp-account-actions">
                          <button
                            type="button"
                            className="button-secondary"
                            disabled={busyId === wf.id}
                            onClick={() => void toggleWorkflow(wf)}
                          >
                            {wf.enabled ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                            {wf.enabled ? 'Pause' : 'Activer'}
                          </button>
                          <button
                            type="button"
                            className="icon-btn-danger"
                            aria-label="Supprimer le scénario"
                            onClick={() => void deleteWorkflow(wf)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {wf.description && <p className="auto-card-desc">{wf.description}</p>}

                      <div className="auto-rule-line">
                        <Mail size={13} />
                        <span>
                          Objet : <strong>{wf.subject}</strong>
                        </span>
                      </div>
                      <div className="auto-rule-line">
                        <Clock size={13} />
                        <span>
                          {info?.usesThreshold
                            ? `Règle : score d’engagement ≥ ${wf.threshold}/100 (alerte interne)`
                            : info?.usesDelay
                              ? `Règle : délai ${formatDelayLabel(wf.delayHours)}`
                              : 'Règle : envoi automatique dès inscription via formulaire RGPD'}
                        </span>
                      </div>

                      <div className="auto-card-stats">
                        <div>
                          <span>Contacts éligibles</span>
                          <strong>{wf.matchingCount.toLocaleString('fr-FR')}</strong>
                        </div>
                        <div>
                          <span>Exécutions</span>
                          <strong>{wf.totalRuns.toLocaleString('fr-FR')}</strong>
                        </div>
                        <div>
                          <span>Dernière exécution</span>
                          <strong>{formatDate(wf.lastRunAt)}</strong>
                        </div>
                      </div>

                      <div className="auto-card-actions">
                        <button type="button" className="button-secondary" onClick={() => openEditWorkflow(wf)}>
                          <Pencil size={13} /> Éditer
                        </button>
                        <button type="button" className="button-secondary" onClick={() => void openAudiencePreview(wf)}>
                          <Users size={13} /> Voir audience ({wf.matchingCount})
                        </button>
                        <button
                          type="button"
                          className="button-secondary"
                          disabled={!smtp.ready}
                          onClick={() => setRunModal({ wf, mode: 'test' })}
                        >
                          <Send size={13} /> Tester e-mail
                        </button>
                        <button
                          type="button"
                          className="button-primary"
                          disabled={!smtp.ready || wf.matchingCount === 0}
                          onClick={() => setRunModal({ wf, mode: 'send' })}
                        >
                          <Play size={13} /> Exécuter ({wf.matchingCount})
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>

            <div className="card-surface auto-card">
              <h2>Modèles prêts à l’emploi</h2>
              <p className="muted-copy">
                Personnalisez avant de sauvegarder, ou ajoutez directement en un clic.
              </p>
              {presets.map((preset) => (
                <div key={preset.key} className="auto-preset">
                  <div className="auto-preset-head">
                    <strong>{preset.name}</strong>
                    <span className="pill pill-info">{AUTOMATION_TRIGGER_INFO[preset.trigger]?.shortLabel}</span>
                  </div>
                  <p>{preset.description}</p>
                  <div className="auto-preset-actions">
                    <button
                      type="button"
                      className="button-primary"
                      onClick={() => openNewWorkflow(preset)}
                    >
                      <Pencil size={13} /> Personnaliser
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      disabled={busyId === preset.key}
                      onClick={() => void addPresetDirect(preset)}
                    >
                      <Plus size={13} /> Ajouter
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* TAB 2: RGPD FORMS */}
      {tab === 'forms' && (
        <div className="auto-card-stack">
          <div className="card-surface auto-card">
            <div className="auto-section-head">
              <div>
                <h2>Formulaires de capture RGPD publiés</h2>
                <p className="muted-copy">
                  Chaque inscription ajoute le contact en base, enregistre la preuve de consentement et déclenche automatiquement vos scénarios « Bienvenue » actifs.
                </p>
              </div>
              <button type="button" className="button-primary" onClick={openNewForm}>
                <Plus size={14} /> Nouveau formulaire
              </button>
            </div>

            {forms.length === 0 ? (
              <div className="smtp-empty">
                <FileText size={24} />
                <p>
                  Aucun formulaire publié. Cliquez sur <strong>« Nouveau formulaire »</strong> pour créer une page d’inscription hébergée sur{' '}
                  <code>/forms/...</code> et obtenir son code HTML d’intégration.
                </p>
              </div>
            ) : (
              <div className="auto-forms-grid">
                {forms.map((form) => {
                  const publicUrl = `${origin}/forms/${form.slug}`;
                  const embed = buildEmbedSnippet(origin, form);
                  return (
                    <article key={form.id} className={`auto-pro-card ${form.enabled ? 'is-on' : ''}`}>
                      <div className="auto-item-head">
                        <div className="auto-item-title-block">
                          <strong>{form.title}</strong>
                          <div className="settings-badges">
                            <span className={`pill ${form.enabled ? 'pill-green' : 'pill-neutral'}`}>
                              {form.enabled ? 'En ligne' : 'En pause'}
                            </span>
                            <span className="pill pill-info">/forms/{form.slug}</span>
                            <span className="pill pill-neutral">{listName(form.listId)}</span>
                          </div>
                        </div>
                        <div className="smtp-account-actions">
                          <button
                            type="button"
                            className="button-secondary"
                            disabled={busyId === form.id}
                            onClick={() => void toggleForm(form)}
                          >
                            {form.enabled ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                            {form.enabled ? 'Pause' : 'Activer'}
                          </button>
                          <button
                            type="button"
                            className="icon-btn-danger"
                            aria-label="Supprimer le formulaire"
                            onClick={() => void deleteForm(form)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      {form.description && <p className="auto-card-desc">{form.description}</p>}

                      <div className="auto-card-stats">
                        <div>
                          <span>Inscriptions réelles</span>
                          <strong>{form.submissionsCount.toLocaleString('fr-FR')}</strong>
                        </div>
                        <div>
                          <span>Bouton</span>
                          <strong>{form.buttonLabel}</strong>
                        </div>
                        <div>
                          <span>Créé le</span>
                          <strong>{formatDate(form.createdAt)}</strong>
                        </div>
                      </div>

                      <div className="auto-card-actions">
                        <button type="button" className="button-secondary" onClick={() => openEditForm(form)}>
                          <Pencil size={13} /> Éditer
                        </button>
                        <button type="button" className="button-secondary" onClick={() => void openSubmissions(form)}>
                          <Users size={13} /> Inscriptions ({form.submissionsCount})
                        </button>
                        <Link href={`/forms/${form.slug}`} target="_blank" className="button-secondary">
                          <ExternalLink size={13} /> Ouvrir
                        </Link>
                        <button
                          type="button"
                          className="button-secondary"
                          onClick={() => setEmbedFormId(embedFormId === form.id ? null : form.id)}
                        >
                          <Code2 size={13} /> Code HTML
                        </button>
                        <button type="button" className="button-ghost" onClick={() => copyText(publicUrl, 'Lien public')}>
                          <Copy size={13} /> Copier lien
                        </button>
                      </div>

                      {embedFormId === form.id && (
                        <div className="embed-box">
                          <pre>
                            <code>{embed}</code>
                          </pre>
                          <button
                            type="button"
                            className="button-secondary"
                            style={{ marginTop: 8 }}
                            onClick={() => copyText(embed, 'Code HTML')}
                          >
                            <Copy size={14} /> Copier le code HTML sécurisé
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: ACTIVITY LOG */}
      {tab === 'activity' && (
        <div className="card-surface auto-card">
          <div className="auto-section-head">
            <div>
              <h2>Journal d’audit &amp; sécurité (120 derniers événements)</h2>
              <p className="muted-copy">Historique réel des envois, modifications, formulaires et actions admin.</p>
            </div>
            <div className="auto-log-search">
              <Search size={16} strokeWidth={2.2} />
              <input
                value={logSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setLogSearch(val);
                  void loadFilteredLogs(logEntity, val);
                }}
                placeholder="Rechercher action, acteur…"
              />
            </div>
          </div>

          <div className="auto-filter-chips">
            <Filter size={13} />
            {ENTITY_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`auto-chip ${logEntity === f.key ? 'is-active' : ''}`}
                onClick={() => {
                  setLogEntity(f.key);
                  void loadFilteredLogs(f.key, logSearch);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          {logs.length === 0 ? (
            <div className="smtp-empty">
              <p>Aucun événement trouvé pour ce filtre.</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="analytics-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Acteur</th>
                    <th>Action</th>
                    <th>Module</th>
                    <th>Détails</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(log.createdAt)}</td>
                      <td>{log.actor}</td>
                      <td>
                        <span className="pill pill-info">{log.action}</span>
                      </td>
                      <td>{log.entity ?? '—'}</td>
                      <td className="auto-meta-cell">{summarizeMetadata(log.metadata)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PRO WORKFLOW EDITOR MODAL */}
      {wfModalOpen && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Éditeur de scénario" onClick={() => setWfModalOpen(false)}>
          <div className="dialog-card auto-modal-pro" onClick={(e) => e.stopPropagation()}>
            <div className="auto-modal-head">
              <div>
                <span className="eyebrow text-teal">
                  <Sparkles size={12} /> {wfDraft.id ? 'MODIFIER LE SCÉNARIO' : 'NOUVEAU SCÉNARIO'}
                </span>
                <h2>{wfDraft.id ? wfDraft.name : 'Configurer une automatisation'}</h2>
              </div>
              <button type="button" className="icon-btn-close" aria-label="Fermer" onClick={() => setWfModalOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <form className="auto-modal-body" onSubmit={(e) => void saveWorkflow(e)}>
              <div className="auto-editor-cols">
                <div className="auto-editor-fields">
                  <div className="form-field">
                    <label htmlFor="m-wf-name">Nom du scénario *</label>
                    <input
                      id="m-wf-name"
                      required
                      value={wfDraft.name}
                      onChange={(e) => setWfDraft((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Ex. Bienvenue nouveaux inscrits auto"
                    />
                  </div>
                  <div className="form-field">
                    <label htmlFor="m-wf-desc">Description interne (facultative)</label>
                    <input
                      id="m-wf-desc"
                      value={wfDraft.description}
                      onChange={(e) => setWfDraft((p) => ({ ...p, description: e.target.value }))}
                      placeholder="Expliquez l’objectif de ce scénario"
                    />
                  </div>

                  <div className="settings-form-grid">
                    <div className="form-field">
                      <label htmlFor="m-wf-trigger">Déclencheur *</label>
                      <select
                        id="m-wf-trigger"
                        value={wfDraft.trigger}
                        onChange={(e) => setWfDraft((p) => ({ ...p, trigger: e.target.value as AutomationTrigger }))}
                      >
                        {Object.entries(AUTOMATION_TRIGGER_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="form-field">
                      <label htmlFor="m-wf-list">Liste ciblée</label>
                      <select
                        id="m-wf-list"
                        value={wfDraft.listId}
                        onChange={(e) => setWfDraft((p) => ({ ...p, listId: e.target.value }))}
                      >
                        <option value="">Tous les contacts actifs</option>
                        {lists.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="auto-trigger-hint">
                    <strong>Comment ça fonctionne :</strong> {draftTriggerInfo.when}
                  </div>

                  {draftTriggerInfo.usesDelay && (
                    <div className="form-field">
                      <label htmlFor="m-wf-delay">{draftTriggerInfo.delayLabel}</label>
                      <input
                        id="m-wf-delay"
                        type="number"
                        min={0}
                        max={8760}
                        value={wfDraft.delayHours}
                        onChange={(e) => setWfDraft((p) => ({ ...p, delayHours: Number(e.target.value) }))}
                      />
                      <div className="auto-quick-chips">
                        {DELAY_QUICK_PICKS.map((pick) => (
                          <button
                            key={pick.hours}
                            type="button"
                            className={`auto-chip ${wfDraft.delayHours === pick.hours ? 'is-active' : ''}`}
                            onClick={() => setWfDraft((p) => ({ ...p, delayHours: pick.hours }))}
                          >
                            {pick.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {draftTriggerInfo.usesThreshold && (
                    <div className="form-field">
                      <label htmlFor="m-wf-threshold">
                        Seuil d’engagement minimal : <strong>{wfDraft.threshold} / 100</strong>
                      </label>
                      <input
                        id="m-wf-threshold"
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={wfDraft.threshold}
                        onChange={(e) => setWfDraft((p) => ({ ...p, threshold: Number(e.target.value) }))}
                      />
                    </div>
                  )}

                  <div className="form-field">
                    <label htmlFor="m-wf-subject">Objet de l’e-mail *</label>
                    <input
                      id="m-wf-subject"
                      required
                      value={wfDraft.subject}
                      onChange={(e) => setWfDraft((p) => ({ ...p, subject: e.target.value }))}
                      placeholder="Bonjour {{prenom}}, voici votre suivi"
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="m-wf-preheader">Pré-en-tête</label>
                    <input id="m-wf-preheader" maxLength={255} value={wfDraft.preheader} onChange={(e) => setWfDraft((p) => ({ ...p, preheader: e.target.value }))} placeholder="Texte d’aperçu affiché après l’objet" />
                  </div>
                  <div className="form-field">
                    <label>Blocs du message *</label>
                    <div className="auto-var-chips">
                      <span>Ajouter :</span>
                      {(['heading', 'paragraph', 'button', 'image', 'divider', 'brand', 'footer', 'html'] as const).map((type) => <button key={type} type="button" onClick={() => addWorkflowBlock(type)}>{type === 'heading' ? 'Titre' : type === 'paragraph' ? 'Texte' : type === 'button' ? 'Bouton' : type === 'image' ? 'Image HTTPS' : type === 'brand' ? 'En-tête de marque' : type === 'footer' ? 'Pied de page' : type === 'html' ? 'HTML sécurisé' : 'Séparateur'}</button>)}
                    </div>
                    <div className="automation-email-blocks">
                      {wfDraft.content.map((block, index) => <div className="campaign-block-card" key={block.id}>
                        <div className="campaign-block-card-head"><strong>{block.type === 'heading' ? 'Titre' : block.type === 'paragraph' ? 'Texte' : block.type === 'button' ? 'Bouton' : block.type === 'image' ? 'Image' : block.type === 'brand' ? 'En-tête' : block.type === 'footer' ? 'Pied de page' : block.type === 'html' ? 'HTML sécurisé' : block.type === 'divider' ? 'Séparateur' : block.type}</strong><button type="button" className="button-ghost" aria-label="Supprimer le bloc" onClick={() => setWfDraft((current) => ({ ...current, content: current.content.filter((_, i) => i !== index) }))}><Trash2 size={14} /></button></div>
                        {block.type === 'html' && <div className="automation-text-editor"><label htmlFor={`automation-html-${block.id}`}>Code HTML du bloc</label><textarea id={`automation-html-${block.id}`} className="automation-html-textarea" rows={8} maxLength={20000} spellCheck={false} value={block.html} onChange={(e) => updateWorkflowBlock(index, { html: e.target.value })} placeholder="Collez ici un fragment HTML (les scripts seront filtrés)." /><small>Le HTML actif dangereux est nettoyé avant l’envoi.</small></div>}
                        {'text' in block && <div className="automation-text-editor"><label htmlFor={`automation-text-${block.id}`}>{block.type === 'heading' ? 'Texte du titre' : block.type === 'paragraph' ? 'Texte du message' : block.type === 'button' ? 'Libellé du bouton' : block.type === 'brand' ? 'Nom affiché' : 'Texte du pied de page'}</label><textarea id={`automation-text-${block.id}`} rows={block.type === 'heading' ? 3 : block.type === 'paragraph' ? 6 : block.type === 'footer' ? 4 : 2} maxLength={block.type === 'heading' ? 600 : block.type === 'paragraph' ? 3000 : block.type === 'footer' ? 1000 : block.type === 'brand' ? 80 : 120} value={block.text} onChange={(e) => updateWorkflowBlock(index, { text: e.target.value })} placeholder={block.type === 'paragraph' ? 'Écrivez votre message. Vous pouvez aérer le texte avec une ligne vide.' : block.type === 'heading' ? 'Saisissez un titre clair et court' : undefined} /><small>Variables disponibles : {'{{prenom}}'}, {'{{nom}}'}, {'{{email}}'}.</small></div>}
                        {(block.type === 'brand' || block.type === 'footer') && <div className="automation-style-controls">{renderAutomationColor(index, 'bgColor', block.bgColor ?? (block.type === 'brand' ? '#0b2a5b' : '#edf2f6'), 'Couleur de fond')}{renderAutomationColor(index, 'color', block.color ?? (block.type === 'brand' ? '#ffffff' : '#728097'), 'Couleur du texte')}<label className="automation-align-control">Alignement <select aria-label="Alignement" value={block.align ?? 'left'} onChange={(e) => updateWorkflowBlock(index, { align: e.target.value })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label></div>}
                        {(block.type === 'heading' || block.type === 'paragraph') && <div className="automation-style-controls">{renderAutomationColor(index, 'color', block.color ?? (block.type === 'heading' ? '#0b2a5b' : '#42536a'), 'Couleur du texte')}<label className="automation-align-control">Alignement <select aria-label="Alignement" value={block.align ?? 'left'} onChange={(e) => updateWorkflowBlock(index, { align: e.target.value })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label><label className="automation-align-control">Taille <input aria-label="Taille de police" type="number" min={block.type === 'heading' ? 16 : 12} max={block.type === 'heading' ? 48 : 32} value={block.fontSize ?? (block.type === 'heading' ? 24 : 16)} onChange={(e) => updateWorkflowBlock(index, { fontSize: Math.min(block.type === 'heading' ? 48 : 32, Math.max(block.type === 'heading' ? 16 : 12, Number(e.target.value))) })} /></label></div>}
                        {block.type === 'button' && <><input aria-label="Lien du bouton" type="url" placeholder="Lien HTTPS du bouton" value={block.url} onChange={(e) => updateWorkflowBlock(index, { url: e.target.value })} /><div className="automation-style-controls">{renderAutomationColor(index, 'bgColor', block.bgColor ?? '#0b2a5b', 'Couleur de fond')}{renderAutomationColor(index, 'textColor', block.textColor ?? '#ffffff', 'Couleur du texte')}</div></>}
                        {block.type === 'image' && <><label className="automation-image-upload">Téléverser une image (JPG, PNG, WebP ou GIF · 2 Mo)<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploadingImageId === block.id} onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadWorkflowImage(index, file); e.currentTarget.value = ''; }} /></label>{uploadingImageId === block.id && <small>Envoi de l’image…</small>}<input aria-label="Ou URL HTTPS de l’image" type="url" placeholder="Ou URL HTTPS de l’image" value={block.url} onChange={(e) => updateWorkflowBlock(index, { url: e.target.value })} /><input aria-label="Texte alternatif de l’image" placeholder="Texte alternatif" value={block.alt} onChange={(e) => updateWorkflowBlock(index, { alt: e.target.value })} /><input aria-label="Lien au clic facultatif" type="url" placeholder="Lien au clic (facultatif)" value={block.linkUrl ?? ''} onChange={(e) => updateWorkflowBlock(index, { linkUrl: e.target.value })} /><label className="automation-style-controls">Largeur (%) <input type="number" min={20} max={100} value={block.widthPct ?? 100} onChange={(e) => updateWorkflowBlock(index, { widthPct: Math.min(100, Math.max(20, Number(e.target.value))) })} /></label></>}
                      </div>)}
                      {!wfDraft.content.length && <p className="muted-copy">Ajoutez au moins un bloc texte, titre, bouton ou image.</p>}
                    </div>
                    <div className="auto-var-chips"><span>Personnaliser :</span>{['{{prenom}}', '{{nom}}', '{{email}}'].map((token) => <button key={token} type="button" onClick={() => setWfDraft((current) => ({ ...current, content: current.content.map((block, i) => i === current.content.length - 1 && 'text' in block ? { ...block, text: `${block.text}${token}` } as EmailTemplateBlock : block) }))}>{token}</button>)}</div>
                  </div>

                  <label className="auto-toggle-row">
                    <input
                      type="checkbox"
                      checked={wfDraft.enabled}
                      onChange={(e) => setWfDraft((p) => ({ ...p, enabled: e.target.checked }))}
                    />
                    <span>Activer ce scénario immédiatement après enregistrement</span>
                  </label>
                </div>

                {/* Live Email Preview */}
                <div className="auto-preview-pane">
                  <div className="auto-preview-head">
                    <Eye size={14} /> Aperçu exemple (Camille Martin)
                  </div>
                  <div className="auto-email-meta">
                    <div><span>De :</span> {smtp.fromEmail || 'expediteur@assurialis.fr'}</div>
                    <div><span>Objet :</span> <strong>{renderAutomationText(wfDraft.subject || '—', SAMPLE_PREVIEW)}</strong></div>
                    {wfDraft.preheader && <div><span>Aperçu :</span> {renderAutomationText(wfDraft.preheader, SAMPLE_PREVIEW)}</div>}
                  </div>
                  <iframe title="Aperçu du courriel automatisé" className="automation-email-preview-frame" sandbox="" srcDoc={renderCampaignEmail({ subject: wfDraft.subject || 'Aperçu', preheader: wfDraft.preheader, blocks: wfDraft.content }, { contact: SAMPLE_PREVIEW, unsubscribeUrl: '' }).html} />
                </div>
              </div>

              <div className="auto-modal-foot">
                <button type="button" className="button-secondary" onClick={() => setWfModalOpen(false)}>
                  Annuler
                </button>
                <button type="submit" className="button-primary" disabled={saving}>
                  {saving ? <LoaderCircle size={15} className="campaign-spin" /> : <CheckCircle2 size={15} />}
                  {wfDraft.id ? 'Enregistrer les modifications' : 'Créer le scénario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AUDIENCE PREVIEW MODAL */}
      {previewWf && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Audience éligible" onClick={() => setPreviewWf(null)}>
          <div className="dialog-card auto-modal-md" onClick={(e) => e.stopPropagation()}>
            <div className="auto-modal-head">
              <div>
                <span className="eyebrow text-teal">AUDIENCE EN TEMPS RÉEL</span>
                <h2>{previewWf.name}</h2>
              </div>
              <button type="button" className="icon-btn-close" aria-label="Fermer" onClick={() => setPreviewWf(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="auto-modal-body">
              <div className="auto-trigger-hint">{previewRule}</div>
              {previewLoading ? (
                <div className="smtp-empty">
                  <LoaderCircle size={20} className="campaign-spin" /> Chargement de la base…
                </div>
              ) : previewContacts.length === 0 ? (
                <div className="smtp-empty">
                  <Users size={22} />
                  <p>Aucun contact actif ne correspond actuellement à ce déclencheur.</p>
                </div>
              ) : (
                <>
                  <p className="muted-copy">
                    <strong>{previewTotal.toLocaleString('fr-FR')}</strong> contact(s) correspondant(s)
                    {previewTotal > previewContacts.length ? ` (affichage des ${previewContacts.length} premiers)` : ''}.
                  </p>
                  <div style={{ overflowX: 'auto' }}>
                    <table className="analytics-table">
                      <thead>
                        <tr>
                          <th>E-mail</th>
                          <th>Nom</th>
                          <th>Score</th>
                          <th>Source</th>
                          <th>Créé le</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewContacts.map((c) => (
                          <tr key={c.id}>
                            <td>{c.email}</td>
                            <td>{[c.prenom, c.nom].filter(Boolean).join(' ') || '—'}</td>
                            <td>{c.engagementScore}/100</td>
                            <td>{c.consentSource ?? '—'}</td>
                            <td>{formatDate(c.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              <div className="auto-modal-foot">
                <button type="button" className="button-secondary" onClick={() => setPreviewWf(null)}>
                  Fermer
                </button>
                {previewTotal > 0 && smtp.ready && (
                  <button
                    type="button"
                    className="button-primary"
                    onClick={() => {
                      const wf = previewWf;
                      setPreviewWf(null);
                      setRunModal({ wf, mode: 'send' });
                    }}
                  >
                    <Play size={14} /> Exécuter maintenant ({previewTotal})
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RUN / TEST MODAL */}
      {runModal && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Exécution du scénario" onClick={() => setRunModal(null)}>
          <div className="dialog-card auto-modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="auto-modal-head">
              <div>
                <span className="eyebrow text-teal">
                  {runModal.mode === 'test' ? 'ENVOI DE TEST RÉEL' : 'EXÉCUTION EN DIRECT'}
                </span>
                <h2>{runModal.wf.name}</h2>
              </div>
              <button type="button" className="icon-btn-close" aria-label="Fermer" onClick={() => setRunModal(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="auto-modal-body">
              {runModal.mode === 'test' ? (
                <>
                  <p className="muted-copy">
                    Envoie 1 e-mail préfixé <code>[TEST]</code> via <strong>{smtp.fromEmail}</strong> avec des variables d’exemple (sans toucher à vos contacts).
                  </p>
                  <div className="form-field">
                    <label htmlFor="run-test-email">Adresse de destination du test</label>
                    <input
                      id="run-test-email"
                      type="email"
                      required
                      value={testEmail}
                      onChange={(e) => setTestEmail(e.target.value)}
                      placeholder="votre.email@exemple.fr"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="auto-trigger-hint">
                    {AUTOMATION_TRIGGER_INFO[runModal.wf.trigger]?.isInternalAlert
                      ? `Un e-mail récapitulatif contenant les ${runModal.wf.matchingCount} lead(s) chaud(s) détecté(s) vous sera envoyé.`
                      : `Envoi réel via ${smtp.fromEmail} jusqu’à ${Math.min(runModal.wf.matchingCount, maxRecipients)} contact(s) actif(s) éligible(s).`}
                  </div>
                  {!AUTOMATION_TRIGGER_INFO[runModal.wf.trigger]?.isInternalAlert && (
                    <div className="form-field">
                      <label htmlFor="run-max">Plafond de sécurité par exécution : {maxRecipients}</label>
                      <input
                        id="run-max"
                        type="range"
                        min={1}
                        max={50}
                        value={maxRecipients}
                        onChange={(e) => setMaxRecipients(Number(e.target.value))}
                      />
                    </div>
                  )}
                </>
              )}
              <div className="auto-modal-foot">
                <button type="button" className="button-secondary" onClick={() => setRunModal(null)}>
                  Annuler
                </button>
                <button type="button" className="button-primary" disabled={running} onClick={() => void executeRun()}>
                  {running ? <LoaderCircle size={15} className="campaign-spin" /> : <Send size={15} />}
                  {runModal.mode === 'test' ? 'Envoyer le test' : 'Confirmer & envoyer'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PRO FORM EDITOR MODAL */}
      {formModalOpen && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Éditeur de formulaire RGPD" onClick={() => setFormModalOpen(false)}>
          <div className="dialog-card auto-modal-pro" onClick={(e) => e.stopPropagation()}>
            <div className="auto-modal-head">
              <div className="auto-modal-head-left">
                <span className="auto-modal-badge">
                  <FileText size={22} />
                </span>
                <div>
                  <span className="eyebrow text-teal">
                    {formDraft.id ? 'MODIFIER LE FORMULAIRE' : 'NOUVEAU FORMULAIRE RGPD'}
                  </span>
                  <h2>{formDraft.title || 'Formulaire d’inscription'}</h2>
                  <p className="auto-modal-subtitle">
                    Collectez des contacts avec consentement RGPD horodaté et déclenchez vos e-mails de bienvenue automatiquement.
                  </p>
                </div>
              </div>
              <button type="button" className="icon-btn-close" aria-label="Fermer" onClick={() => setFormModalOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <form className="auto-modal-form-shell" onSubmit={(e) => void saveForm(e)}>
              <div className="auto-modal-body">
                <div className="auto-editor-cols">
                  <div className="auto-editor-fields">
                    <section className="auto-form-section">
                      <div className="auto-form-section-head">
                        <span>01 · Lien public &amp; destination</span>
                        <small>Adresse unique</small>
                      </div>
                      <div className="auto-form-grid-2">
                        <div className="form-field">
                          <label htmlFor="m-f-slug">Identifiant URL (slug) *</label>
                          <div className="auto-slug-wrap">
                            <span className="auto-slug-prefix">/forms/</span>
                            <input
                              id="m-f-slug"
                              required
                              value={formDraft.slug}
                              onChange={(e) =>
                                setFormDraft((p) => ({
                                  ...p,
                                  slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
                                }))
                              }
                              placeholder="devis-auto"
                            />
                          </div>
                        </div>
                        <div className="form-field">
                          <label htmlFor="m-f-list">Liste de destination</label>
                          <select
                            id="m-f-list"
                            value={formDraft.listId}
                            onChange={(e) => setFormDraft((p) => ({ ...p, listId: e.target.value }))}
                          >
                            <option value="">Aucune liste spécifique</option>
                            {lists.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="auto-url-hint">
                        <ExternalLink size={13} />
                        <span>
                          Lien public : <code>{origin}/forms/{formDraft.slug || '...'}</code>
                        </span>
                      </div>
                    </section>

                    <section className="auto-form-section">
                      <div className="auto-form-section-head">
                        <span>02 · Contenu visible par vos prospects</span>
                        <small>Rendu en direct à droite</small>
                      </div>
                      <div className="form-field">
                        <label htmlFor="m-f-title">Titre public *</label>
                        <input
                          id="m-f-title"
                          required
                          maxLength={140}
                          value={formDraft.title}
                          onChange={(e) => setFormDraft((p) => ({ ...p, title: e.target.value }))}
                          placeholder="Ex. Recevez votre devis assurance en 2 minutes"
                        />
                      </div>
                      <div className="form-field">
                        <label htmlFor="m-f-desc">Sous-titre rassurant</label>
                        <input
                          id="m-f-desc"
                          maxLength={400}
                          value={formDraft.description}
                          onChange={(e) => setFormDraft((p) => ({ ...p, description: e.target.value }))}
                          placeholder="Ex. Guides pratiques auto, habitation et santé — sans spam."
                        />
                      </div>
                      <div className="form-field">
                        <label htmlFor="m-f-btn">Texte du bouton d’action *</label>
                        <input
                          id="m-f-btn"
                          required
                          maxLength={60}
                          value={formDraft.buttonLabel}
                          onChange={(e) => setFormDraft((p) => ({ ...p, buttonLabel: e.target.value }))}
                          placeholder="Je m’inscris"
                        />
                      </div>
                    </section>

                    <section className="auto-form-section">
                      <div className="auto-form-section-head">
                        <span>03 · Conformité RGPD &amp; confirmation</span>
                        <small>Preuve horodatée</small>
                      </div>
                      <div className="form-field">
                        <div className="auto-label-row">
                          <label htmlFor="m-f-consent">Texte de consentement RGPD *</label>
                          <span className="auto-char-count">{formDraft.consentText.length} / 500</span>
                        </div>
                        <textarea
                          id="m-f-consent"
                          required
                          maxLength={500}
                          rows={3}
                          value={formDraft.consentText}
                          onChange={(e) => setFormDraft((p) => ({ ...p, consentText: e.target.value }))}
                        />
                      </div>
                      <div className="form-field">
                        <label htmlFor="m-f-success">Message affiché après inscription *</label>
                        <input
                          id="m-f-success"
                          required
                          maxLength={300}
                          value={formDraft.successMessage}
                          onChange={(e) => setFormDraft((p) => ({ ...p, successMessage: e.target.value }))}
                        />
                      </div>
                      <label className={`auto-toggle-card ${formDraft.enabled ? 'is-on' : ''}`}>
                        <div className="auto-toggle-card-left">
                          <input
                            type="checkbox"
                            checked={formDraft.enabled}
                            onChange={(e) => setFormDraft((p) => ({ ...p, enabled: e.target.checked }))}
                          />
                          <div>
                            <strong>{formDraft.enabled ? 'Formulaire en ligne' : 'Formulaire en pause'}</strong>
                            <small>
                              {formDraft.enabled
                                ? 'Accessible immédiatement aux visiteurs et intégré via HTML.'
                                : 'Masqué temporairement (les anciennes inscriptions sont conservées).'}
                            </small>
                          </div>
                        </div>
                        <span className={`pill ${formDraft.enabled ? 'pill-green' : 'pill-neutral'}`}>
                          {formDraft.enabled ? 'Actif' : 'Brouillon'}
                        </span>
                      </label>
                    </section>
                  </div>

                  {/* Realistic Browser Window Live Preview */}
                  <div className="auto-preview-pane">
                    <div className="auto-preview-topbar">
                      <div className="auto-preview-head">
                        <Eye size={14} /> Aperçu en direct
                      </div>
                      <div className="auto-preview-switch">
                        <button
                          type="button"
                          className={formPreviewTab === 'form' ? 'is-active' : ''}
                          onClick={() => setFormPreviewTab('form')}
                        >
                          Formulaire
                        </button>
                        <button
                          type="button"
                          className={formPreviewTab === 'success' ? 'is-active' : ''}
                          onClick={() => setFormPreviewTab('success')}
                        >
                          Confirmation
                        </button>
                      </div>
                    </div>

                    <div className="auto-browser-frame">
                      <div className="auto-browser-chrome">
                        <span className="auto-browser-dots">
                          <span />
                          <span />
                          <span />
                        </span>
                        <span className="auto-browser-url">
                          {origin.replace(/^https?:\/\//, '')}/forms/{formDraft.slug || '...'}
                        </span>
                      </div>

                      <div className="auto-browser-canvas">
                        <div className="auto-form-preview">
                          <div className="auto-email-brand">ASSURIALIS</div>
                          <h3>{formDraft.title || 'Titre du formulaire'}</h3>
                          {formDraft.description && <p>{formDraft.description}</p>}

                          {formPreviewTab === 'form' ? (
                            <>
                              <div className="auto-fp-input">Prénom</div>
                              <div className="auto-fp-input">Nom</div>
                              <div className="auto-fp-input">Adresse e-mail *</div>
                              <div className="auto-fp-consent">
                                <span className="auto-fp-box" />
                                <span>{formDraft.consentText || 'Texte de consentement RGPD'}</span>
                              </div>
                              <div className="auto-fp-btn">{formDraft.buttonLabel || 'Je m’inscris'}</div>
                              <div className="auto-fp-trust">
                                <ShieldCheck size={13} /> Données protégées · Consentement RGPD horodaté
                              </div>
                            </>
                          ) : (
                            <div className="auto-form-preview-success">
                              <CheckCircle2 size={28} />
                              <strong>{formDraft.successMessage || 'Merci, votre inscription a bien été enregistrée.'}</strong>
                              <p>Votre consentement a bien été enregistré conformément au RGPD.</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="auto-modal-foot-bar">
                <span className="auto-modal-foot-hint">
                  Appuyez sur <strong>Échap</strong> pour fermer sans enregistrer
                </span>
                <div className="auto-modal-foot-actions">
                  <button type="button" className="button-secondary" onClick={() => setFormModalOpen(false)}>
                    Annuler
                  </button>
                  <button type="submit" className="button-primary" disabled={saving}>
                    {saving ? <LoaderCircle size={15} className="campaign-spin" /> : <CheckCircle2 size={15} />}
                    {formDraft.id ? 'Enregistrer les modifications' : 'Publier le formulaire'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUBMISSIONS MODAL */}
      {subsForm && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label="Inscriptions du formulaire" onClick={() => setSubsForm(null)}>
          <div className="dialog-card auto-modal-md" onClick={(e) => e.stopPropagation()}>
            <div className="auto-modal-head">
              <div>
                <span className="eyebrow text-teal">INSCRIPTIONS RÉELLES · /forms/{subsForm.slug}</span>
                <h2>{subsForm.title}</h2>
              </div>
              <button type="button" className="icon-btn-close" aria-label="Fermer" onClick={() => setSubsForm(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="auto-modal-body">
              {subsLoading ? (
                <div className="smtp-empty">
                  <LoaderCircle size={20} className="campaign-spin" /> Chargement…
                </div>
              ) : subsRows.length === 0 ? (
                <div className="smtp-empty">
                  <Users size={22} />
                  <p>Aucune inscription enregistrée sur ce formulaire pour le moment.</p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="analytics-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>E-mail</th>
                        <th>Prénom</th>
                        <th>Nom</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subsRows.map((s) => (
                        <tr key={s.id}>
                          <td>{formatDate(s.createdAt)}</td>
                          <td>{s.email}</td>
                          <td>{s.prenom || '—'}</td>
                          <td>{s.nom || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="auto-modal-foot">
                <button type="button" className="button-secondary" onClick={() => setSubsForm(null)}>
                  Fermer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
