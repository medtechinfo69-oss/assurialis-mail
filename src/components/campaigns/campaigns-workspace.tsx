'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowUp, BarChart3, CalendarClock, Check, ChevronDown, CircleAlert,
  CircleCheck, Clock3, Eye, FileText, LoaderCircle, Mail, Pause, Pencil, Play, Plus,
  RefreshCw, Save, Search, Send, ShieldCheck, Trash2, Users, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { PERSONALIZATION_FIELDS, SAMPLE_CONTACT, personalizePlainText, type EmailTemplate, type EmailTemplateBlock, type TemplateContact } from '@/lib/email/templates';
import { renderCampaignPreviewHtml } from '@/lib/email/campaign-render';
import type { CampaignAudience } from '@/lib/campaign-audience';
import type { CampaignReadinessCheck } from '@/lib/campaign-readiness';
import { LiveNumber, useLive } from '@/components/live/live-provider';

type SenderOption = {
  id: string;
  email: string;
  displayName: string;
  status: string;
  emailVerifiedAt: string | null;
  replyTo: string | null;
  domain: { id: string; domain: string; status: string; lastCheckedAt: string | null };
  ready: boolean;
};

type CampaignSummary = {
  id: string;
  name: string;
  subject: string | null;
  preheader: string | null;
  templateId: string | null;
  templateName: string | null;
  audience: unknown;
  sender: { id: string; displayName: string; email: string; status: string } | null;
  smtpAccountId?: string | null;
  status: string;
  scheduledAt: string | null;
  snapshotAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  pendingCount?: number;
  inFlightCount?: number;
  remainingCount?: number;
  progressPct?: number;
  opens: number;
  clicks: number;
  deliveryStatuses: Record<string, number>;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

type SmtpAccountOption = {
  id: string;
  label: string;
  fromEmail: string;
  fromName: string;
  host: string;
  dailyLimit: number;
  isEnabled: boolean;
  isConsumer: boolean;
};

type CampaignDraft = {
  name: string;
  subject: string;
  preheader: string;
  senderId: string;
  smtpAccountId: string;
  templateId: string;
  templateName: string;
  audience: CampaignAudience;
  blocks: EmailTemplateBlock[];
};

type WorkspaceData = {
  campaigns: CampaignSummary[];
  senders: SenderOption[];
  smtpAccounts: SmtpAccountOption[];
  templates: EmailTemplate[];
  lists: { id: string; name: string; memberCount: number }[];
  segments: { id: string; name: string }[];
  envSmtp?: { fromEmail: string; host: string; dailyLimit: number } | null;
  totalDailyCapacity?: number;
  readiness: { provider: string; ready: boolean; directMode?: boolean; checks: CampaignReadinessCheck[] };
  warmup: { enabled: boolean; startedAt: string | null; hourlyLimit: number } | null;
};

type CampaignDetail = CampaignSummary & {
  content: unknown;
  jobs: { id: string; kind: string; status: string; runAt: string; lastError: string | null; completedAt: string | null }[];
  deliveryStats: Record<string, { count: number; opens: number; clicks: number }>;
  events: { type: string; source: string; url: string | null; occurredAt: string }[];
};

type View = 'library' | 'editor' | 'detail';

const newBlockId = () => globalThis.crypto?.randomUUID?.() ?? `block-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    DRAFT: 'Brouillon', SCHEDULED: 'Programmé', SENDING: 'En cours', PAUSED: 'En pause',
    COMPLETED: 'Terminé', CANCELLED: 'Annulé', FAILED: 'Échec',
  };
  return labels[status] ?? status;
}

function statusTone(status: string) {
  if (status === 'SENDING') return 'active';
  if (status === 'SCHEDULED') return 'scheduled';
  if (status === 'COMPLETED') return 'complete';
  if (status === 'FAILED' || status === 'CANCELLED') return 'danger';
  if (status === 'PAUSED') return 'paused';
  return 'draft';
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function blockName(block: EmailTemplateBlock['type']) {
  if (block === 'heading') return 'Titre';
  if (block === 'paragraph') return 'Texte';
  if (block === 'button') return 'Bouton';
  if (block === 'image') return 'Image';
  if (block === 'spacer') return 'Espace';
  if (block === 'html') return 'HTML libre';
  if (block === 'footer') return 'Pied de page';
  if (block === 'brand') return 'Marque / en-tête';
  return 'Séparateur';
}

function boundedStyleNumber(raw: string, min: number, max: number, fallback: number) {
  const value = Number(raw);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

function getDraftPreflightError(draft: CampaignDraft) {
  if (draft.name.trim().length < 2) return 'Saisissez un nom de campagne (au moins 2 caractères).';
  if (!draft.subject.trim()) return 'Saisissez l’objet de l’e-mail avant l’envoi.';
  if (draft.audience.type === 'list' && !draft.audience.listId) return 'Sélectionnez une liste de destinataires.';
  if (draft.audience.type === 'segment' && !draft.audience.segmentId) return 'Sélectionnez un segment de destinataires.';
  if (!draft.blocks.some((block) => block.type !== 'divider' && block.type !== 'footer' && block.type !== 'brand')) return 'Ajoutez au moins un bloc de contenu dans 03 · CORPS.';
  return null;
}

function dateTimeLocalInOneHour() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function dateTimeLocalMin() {
  const date = new Date(Date.now() + 2 * 60 * 1000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function normalizeAudience(value: unknown): CampaignAudience {
  if (value && typeof value === 'object' && 'type' in value) {
    const item = value as { type?: unknown; listId?: unknown; segmentId?: unknown };
    if (item.type === 'list' && typeof item.listId === 'string') return { type: 'list', listId: item.listId };
    if (item.type === 'segment' && typeof item.segmentId === 'string') return { type: 'segment', segmentId: item.segmentId };
  }
  return { type: 'all' };
}

export function CampaignsWorkspace() {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [view, setView] = useState<View>('library');
  const [draft, setDraft] = useState<CampaignDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [storageError, setStorageError] = useState('');
  const [saving, setSaving] = useState(false);
  const [estimating, setEstimating] = useState(false);
  const [eligibleCount, setEligibleCount] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [launchOpen, setLaunchOpen] = useState(false);
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now');
  const [scheduledLocal, setScheduledLocal] = useState(dateTimeLocalInOneHour());
  const [confirmed, setConfirmed] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; status: string; totalRecipients: number; sentCount: number } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [sampleContact, setSampleContact] = useState<TemplateContact>(SAMPLE_CONTACT);
  const [previewMobile, setPreviewMobile] = useState(false);
  const [deliverabilityBusy, setDeliverabilityBusy] = useState(false);
  const [uploadingImageId, setUploadingImageId] = useState<string | null>(null);
  const [deliverability, setDeliverability] = useState<{ analysis?: { score: number; grade: string; summary: string; checks: { label: string; status: string; detail: string; suggestion: string | null }[] }; senderDns?: { domain: string; mx: boolean | null; spf: boolean | null; dmarc: boolean | null; notes: string[] } | null } | null>(null);
  const { live, refresh: refreshLive } = useLive();
  const prevLiveSigRef = useRef<string | null>(null);

  const loadWorkspace = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setStorageError('');
    }
    try {
      const response = await fetch('/api/campaigns', { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Impossible de charger les campagnes.');
      setData(payload as WorkspaceData);
    } catch (error) {
      if (!silent) setStorageError(error instanceof Error ? error.message : 'Impossible de charger les campagnes.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const refreshDetailSilent = useCallback(async (campaignId: string) => {
    try {
      const response = await fetch(`/api/campaigns/${campaignId}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (response.ok && payload.campaign) {
        setDetail(payload.campaign as CampaignDetail);
      }
    } catch {
      // Ignore transient poll errors.
    }
  }, []);

  useEffect(() => { void loadWorkspace(); }, [loadWorkspace]);

  const liveSig = live
    ? `${live.sendingQueue.remainingActive}|${live.sendingQueue.sentActive}|${live.sendingQueue.inFlightDeliveries}|${live.totals.sentAll}|${live.totals.opensAll}|${live.totals.clicksAll}|${live.recentEvents[0]?.id ?? ''}|${live.campaigns.map((c) => `${c.id}:${c.status}:${c.sentCount}:${c.remainingCount}`).join(',')}`
    : '';
  useEffect(() => {
    if (!liveSig) return;
    if (prevLiveSigRef.current === null) {
      prevLiveSigRef.current = liveSig;
      return;
    }
    if (prevLiveSigRef.current !== liveSig) {
      prevLiveSigRef.current = liveSig;
      void loadWorkspace(true);
      if (view === 'detail' && detail?.id) {
        void refreshDetailSilent(detail.id);
      }
    }
  }, [liveSig, loadWorkspace, refreshDetailSilent, view, detail?.id]);

  const selectedSender = data?.senders.find((sender) => sender.id === draft?.senderId) ?? null;
  const selectedSmtpAccount = data?.smtpAccounts?.find((account) => account.id === draft?.smtpAccountId) ?? null;
  const baseQueueReady = (data?.readiness.checks ?? [])
    .filter((check) => check.key === 'origin')
    .every((check) => !check.required || check.ready);
  const enabledSmtpCount = (data?.smtpAccounts ?? []).filter((a) => a.isEnabled).length;
  const hasAutoRotatePool = enabledSmtpCount > 0 || Boolean(data?.envSmtp);
  const globalChecks = (data?.readiness.checks ?? []).filter((check) => check.key !== 'sender' && check.key !== 'domain' && check.key !== 'from');
  const canSend = selectedSmtpAccount
    ? Boolean(selectedSmtpAccount.isEnabled && baseQueueReady)
    : selectedSender
      ? Boolean(selectedSender.ready && baseQueueReady)
      : Boolean(hasAutoRotatePool && baseQueueReady);
  const filteredCampaigns = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('fr');
    return (data?.campaigns ?? []).filter((campaign) => {
      const matchesStatus = filterStatus === 'ALL' || campaign.status === filterStatus;
      const matchesQuery = !needle || [campaign.name, campaign.subject ?? '', campaign.templateName ?? '', campaign.sender?.email ?? '']
        .some((value) => value.toLocaleLowerCase('fr').includes(needle));
      return matchesStatus && matchesQuery;
    });
  }, [data, query, filterStatus]);

  const getAudienceCount = useCallback(async (audience: CampaignAudience) => {
    setEstimating(true);
    try {
      const response = await fetch('/api/campaigns/estimate', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ audience }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Estimation impossible.');
      setEligibleCount(Number(payload.eligibleCount) || 0);
    } catch (error) {
      setEligibleCount(null);
      toast.error(error instanceof Error ? error.message : 'Estimation impossible.');
    } finally {
      setEstimating(false);
    }
  }, []);

  const draftAudience = draft?.audience;
  useEffect(() => {
    if (view !== 'editor' || !draftAudience) return;
    const timer = window.setTimeout(() => { void getAudienceCount(draftAudience); }, 300);
    return () => window.clearTimeout(timer);
  }, [view, draftAudience, getAudienceCount]);

  function startNew() {
    setDraft({
      name: 'Nouvelle campagne', subject: '', preheader: '', senderId: '', smtpAccountId: '',
      templateId: '', templateName: '', audience: { type: 'all' },
      blocks: [
        { id: newBlockId(), type: 'brand', text: 'ASSURIALIS' },
        { id: newBlockId(), type: 'heading', text: 'Votre titre' },
        { id: newBlockId(), type: 'paragraph', text: 'Rédigez votre message ici.' },
        { id: newBlockId(), type: 'footer', text: 'Assurialis · L’assurance en toute confiance.\nVous recevez cette communication après avoir donné votre consentement.' },
      ],
    });
    setEditingId(null); setEligibleCount(null); setView('editor');
  }

  async function openCampaign(campaign: CampaignSummary, mode: 'edit' | 'detail') {
    if (mode === 'edit' && campaign.status === 'DRAFT') {
      setLoadingDetail(true);
      try {
        const response = await fetch(`/api/campaigns/${campaign.id}`, { cache: 'no-store' });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Impossible d’ouvrir le brouillon.');
        const item = payload.campaign as CampaignDetail;
        const blocks = Array.isArray(item.content) ? item.content as EmailTemplateBlock[] : [];
        if (!blocks.some((block) => block.type === 'brand')) blocks.unshift({ id: 'brand-name', type: 'brand', text: 'ASSURIALIS' });
        if (!blocks.some((block) => block.type === 'footer')) blocks.push({ id: 'footer-legal', type: 'footer', text: 'Assurialis · L’assurance en toute confiance.\nVous recevez cette communication après avoir donné votre consentement.' });
        setDraft({
          name: item.name,
          subject: item.subject ?? '',
          preheader: item.preheader ?? '',
          senderId: (item as CampaignDetail & { senderId?: string | null }).senderId ?? '',
          smtpAccountId: (item as CampaignDetail & { smtpAccountId?: string | null }).smtpAccountId ?? '',
          templateId: item.templateId ?? '',
          templateName: item.templateName ?? '',
          audience: normalizeAudience(item.audience),
          blocks,
        });
        setEditingId(item.id);
        setEligibleCount(item.totalRecipients || null);
        setView('editor');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Impossible d’ouvrir le brouillon.');
      } finally {
        setLoadingDetail(false);
      }
      return;
    }
    setLoadingDetail(true);
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}`, { cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Impossible de charger le suivi.');
      setDetail(payload.campaign as CampaignDetail);
      setView('detail');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible de charger le suivi.');
    } finally {
      setLoadingDetail(false);
    }
  }


  function updateDraft<K extends keyof CampaignDraft>(key: K, value: CampaignDraft[K]) {
    setDraft((current) => current ? { ...current, [key]: value } : current);
  }

  function updateBlock(index: number, patch: Partial<EmailTemplateBlock>) {
    setDraft((current) => current ? {
      ...current,
      blocks: current.blocks.map((block, blockIndex) => blockIndex === index ? { ...block, ...patch } as EmailTemplateBlock : block),
    } : current);
  }

  function moveBlock(index: number, direction: -1 | 1) {
    setDraft((current) => {
      if (!current) return current;
      const target = index + direction;
      if (target < 0 || target >= current.blocks.length) return current;
      const blocks = [...current.blocks];
      [blocks[index], blocks[target]] = [blocks[target]!, blocks[index]!];
      return { ...current, blocks };
    });
  }

  function addBlock(type: EmailTemplateBlock['type']) {
    const block: EmailTemplateBlock = type === 'heading'
      ? { id: newBlockId(), type, text: 'Votre titre' }
      : type === 'paragraph'
        ? { id: newBlockId(), type, text: 'Votre message' }
        : type === 'button'
          ? { id: newBlockId(), type, text: 'En savoir plus', url: '' }
          : type === 'image'
            ? { id: newBlockId(), type, url: '', alt: 'Visuel Assurialis', widthPct: 100, align: 'center' }
            : type === 'spacer'
              ? { id: newBlockId(), type, height: 24 }
              : type === 'html'
                ? { id: newBlockId(), type, html: '<p style="font-family:Arial,sans-serif;color:#162b47">Votre bloc HTML personnalisé…</p>' }
                : (type === 'footer' || type === 'brand')
                  ? { id: newBlockId(), type, text: type === 'brand' ? 'ASSURIALIS' : '' }
                  : { id: newBlockId(), type };
    setDraft((current) => current ? { ...current, blocks: [...current.blocks, block] } : current);
  }

  function removeBlock(index: number) {
    setDraft((current) => current ? { ...current, blocks: current.blocks.filter((_, blockIndex) => blockIndex !== index) } : current);
  }

  async function uploadCampaignImage(index: number, file: File) {
    setUploadingImageId(draft?.blocks[index]?.id ?? null);
    try {
      const form = new FormData(); form.append('image', file);
      const response = await fetch('/api/campaign-assets/upload', { method: 'POST', body: form });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Téléversement de l’image impossible.');
      updateBlock(index, { url: payload.url, alt: payload.alt || file.name });
      toast.success('Image ajoutée au brouillon.');
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Téléversement impossible.'); }
    finally { setUploadingImageId(null); }
  }

  async function checkDeliverability() {
    if (!draft) return;
    setDeliverabilityBusy(true);
    try {
      const bodyText = draft.blocks.filter((block) => block.type !== 'footer').map((block) => block.type === 'button' ? `${block.text} ${block.url}` : block.type === 'html' ? block.html.replace(/<[^>]*>/g, ' ') : 'text' in block ? block.text : '').join('\n');
      const response = await fetch('/api/spam-check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subject: draft.subject, preheader: draft.preheader, bodyText, fromEmail: selectedSmtpAccount?.fromEmail ?? selectedSender?.email ?? data?.envSmtp?.fromEmail ?? '' }) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Vérification impossible.');
      setDeliverability(payload);
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Vérification impossible.'); }
    finally { setDeliverabilityBusy(false); }
  }

  async function saveDraft(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!draft || saving) return null;
    const preflightError = getDraftPreflightError(draft);
    if (preflightError) { toast.error(preflightError); return null; }
    setSaving(true);
    try {
      const body = {
        ...draft,
        senderId: draft.senderId || null,
        smtpAccountId: draft.smtpAccountId || null,
        templateId: draft.templateId || null,
        templateName: draft.templateName || null,
      };
      const response = await fetch(editingId ? `/api/campaigns/${editingId}` : '/api/campaigns', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Impossible d’enregistrer le brouillon.');
      const saved = payload.campaign as { id: string };
      setEditingId(saved.id);
      await loadWorkspace();
      toast.success('Brouillon enregistré.');
      return saved.id;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible d’enregistrer le brouillon.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function launchCampaign() {
    if (!draft || !canSend || eligibleCount === null || eligibleCount < 1) return;
    const preflightError = getDraftPreflightError(draft);
    if (preflightError) { toast.error(preflightError); return; }
    setSaving(true);
    try {
      const savedId = await saveDraft();
      if (!savedId) return;
      const scheduledAt = scheduleMode === 'later' ? new Date(scheduledLocal).toISOString() : undefined;
      const response = await fetch(`/api/campaigns/${savedId}/launch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(scheduledAt ? { scheduledAt } : {}),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 202) throw new Error(typeof payload.error === 'string' ? payload.error : 'Impossible de programmer la campagne.');
      setLaunchOpen(false);
      setConfirmed(false);
      await Promise.all([loadWorkspace(true), refreshLive()]);
      if (payload.queued === false) {
        setView('library');
        toast.warning(typeof payload.message === 'string' ? payload.message : 'Campagne enregistrée, publication en attente.');
      } else {
        // Open live detail view right away so the user watches 400 -> 399 -> ... in real time.
        toast.success(scheduleMode === 'now' ? 'Envoi démarré en temps réel.' : 'Campagne programmée.');
        await openCampaign({ id: savedId } as CampaignSummary, 'detail');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible de lancer la campagne.');
    } finally {
      setSaving(false);
    }
  }

  async function runAction(campaignId: string, action: 'pause' | 'resume' | 'cancel') {
    if (action === 'cancel' && !window.confirm('Annuler cette campagne ? Les messages déjà transmis au serveur SMTP ne peuvent pas être rappelés.')) return;
    setActionBusy(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/actions`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok && response.status !== 202) throw new Error(typeof payload.error === 'string' ? payload.error : 'Action impossible.');
      await loadWorkspace();
      if (view === 'detail') await openCampaign((data?.campaigns ?? []).find((item) => item.id === campaignId) ?? ({ id: campaignId } as CampaignSummary), 'detail');
      toast.success(action === 'pause' ? 'Campagne mise en pause.' : action === 'resume' ? 'Reprise demandée.' : 'Campagne annulée.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action impossible.');
    } finally {
      setActionBusy(false);
    }
  }

  useEffect(() => {
    if (!deleteTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !deleting) setDeleteTarget(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, deleting]);

  function requestDeleteCampaign(target: { id: string; name: string; status: string; totalRecipients: number; sentCount: number }) {
    setDeleteTarget(target);
  }

  async function confirmDeleteCampaign() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/campaigns/${deleteTarget.id}`, { method: 'DELETE' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Suppression impossible.');
      const wasDraft = deleteTarget.status === 'DRAFT';
      const deletedId = deleteTarget.id;
      setDeleteTarget(null);
      if (detail?.id === deletedId) {
        setDetail(null);
        setView('library');
      }
      if (editingId === deletedId) {
        setEditingId(null);
        setDraft(null);
        setView('library');
      }
      await loadWorkspace();
      void refreshLive();
      toast.success(wasDraft ? 'Brouillon supprimé.' : 'Campagne supprimée définitivement.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Suppression impossible.');
    } finally {
      setDeleting(false);
    }
  }

  const deleteModal = deleteTarget ? (
    <div
      className="campaign-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) setDeleteTarget(null);
      }}
    >
      <section className="campaign-launch-modal campaign-delete-modal card-surface" role="dialog" aria-modal="true" aria-labelledby="campaign-delete-title">
        <button
          type="button"
          className="campaign-modal-close"
          onClick={() => setDeleteTarget(null)}
          disabled={deleting}
          aria-label="Fermer"
        >
          <X size={17} />
        </button>
        <span className="campaign-modal-icon campaign-delete-modal-icon"><Trash2 size={19} /></span>
        <span className="eyebrow" style={{ color: '#b9383d' }}>SUPPRESSION DÉFINITIVE</span>
        <h2 id="campaign-delete-title">Supprimer cette campagne ?</h2>
        <div className="campaign-launch-summary">
          <strong>{deleteTarget.name}</strong>
          <span>Statut actuel : {statusLabel(deleteTarget.status)}</span>
          <small>
            {deleteTarget.totalRecipients.toLocaleString('fr-FR')} destinataire{deleteTarget.totalRecipients > 1 ? 's' : ''} · {deleteTarget.sentCount.toLocaleString('fr-FR')} e-mail{deleteTarget.sentCount > 1 ? 's' : ''} accepté{deleteTarget.sentCount > 1 ? 's' : ''}
          </small>
        </div>
        <div className="campaign-delete-warning">
          <CircleAlert size={15} />
          <span>
            {['SCHEDULED', 'SENDING'].includes(deleteTarget.status)
              ? 'Cette campagne est en cours ou programmée : sa suppression arrête immédiatement les envois restants et efface définitivement son historique.'
              : deleteTarget.status === 'DRAFT'
                ? 'Ce brouillon sera définitivement supprimé de votre espace.'
                : 'La campagne, ses destinataires et toutes ses statistiques (ouvertures, clics, événements) seront définitivement effacés.'}
          </span>
        </div>
        <div className="campaign-modal-actions">
          <button type="button" className="button-secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
            Annuler
          </button>
          <button type="button" className="campaign-danger-btn" onClick={() => void confirmDeleteCampaign()} disabled={deleting}>
            {deleting ? <><LoaderCircle size={14} className="campaign-spin" /> Suppression…</> : <><Trash2 size={14} /> Supprimer définitivement</>}
          </button>
        </div>
      </section>
    </div>
  ) : null;

  if (view === 'editor' && draft) {
    const previewContent = { subject: draft.subject || 'Objet de votre e-mail', preheader: draft.preheader, blocks: draft.blocks };
    const campaignPreview = renderCampaignPreviewHtml(previewContent, sampleContact);
    const draftPreflightError = getDraftPreflightError(draft);
    return (
      <div className="page-wrap campaigns-page campaign-editor-page">
        <div className="campaign-editor-topbar">
          <button type="button" className="button-secondary button-small" onClick={() => setView('library')}><ArrowLeft size={14} /> Campagnes</button>
          <div><span className="eyebrow text-teal">CRÉATION</span><h1>{editingId ? 'Modifier le brouillon' : 'Créer une campagne'}</h1></div>
          <button type="button" className="button-primary button-small" onClick={() => void saveDraft()} disabled={saving || Boolean(draftPreflightError)}><Save size={14} /> {saving ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
        <form className="campaign-editor-grid" onSubmit={(event) => void saveDraft(event)}>
          <div className="campaign-editor-controls">
            <section className="campaign-form-card card-surface">
              <div className="campaign-section-title"><div><span className="eyebrow text-teal">01 · MESSAGE</span><h2>Contenu de la campagne</h2></div><Mail size={18} /></div>
              <div className="campaign-form-grid">
                <div className="form-field campaign-field-wide"><label htmlFor="campaign-name">Nom interne</label><input id="campaign-name" required maxLength={160} value={draft.name} onChange={(event) => updateDraft('name', event.target.value)} placeholder="Ex. Information clients — décembre" /></div>
                <div className="form-field campaign-field-wide"><label htmlFor="campaign-subject">Objet de l’e-mail</label><input id="campaign-subject" required maxLength={255} value={draft.subject} onChange={(event) => updateDraft('subject', event.target.value)} /></div>
                <div className="form-field campaign-field-wide"><label htmlFor="campaign-preheader">Pré-en-tête</label><input id="campaign-preheader" maxLength={255} value={draft.preheader} onChange={(event) => updateDraft('preheader', event.target.value)} placeholder="Courte phrase affichée après l’objet" /></div>
                <div className="form-field campaign-field-wide">
                  <label htmlFor="campaign-sender">Expéditeur (sans domaine requis · multi-comptes)</label>
                  <div className="campaign-select-wrap">
                    <select
                      id="campaign-sender"
                      value={draft.smtpAccountId ? `smtp:${draft.smtpAccountId}` : (draft.senderId ? `sender:${draft.senderId}` : '')}
                      onChange={(event) => {
                        const val = event.target.value;
                        if (val.startsWith('smtp:')) {
                          setDraft((current) => current ? { ...current, smtpAccountId: val.slice(5), senderId: '' } : current);
                        } else if (val.startsWith('sender:')) {
                          setDraft((current) => current ? { ...current, senderId: val.slice(7), smtpAccountId: '' } : current);
                        } else {
                          setDraft((current) => current ? { ...current, senderId: '', smtpAccountId: '' } : current);
                        }
                      }}
                    >
                      <option value="">
                        Rotation automatique — tous mes comptes actifs ({(data?.totalDailyCapacity ?? 0).toLocaleString('fr-FR')} e-mails/j)
                      </option>
                      {(data?.smtpAccounts?.length ?? 0) > 0 && (
                        <optgroup label="Choisir un compte SMTP précis">
                          {(data?.smtpAccounts ?? []).map((account) => (
                            <option key={account.id} value={`smtp:${account.id}`}>
                              {account.fromName} · {account.fromEmail} ({account.dailyLimit}/j){account.isEnabled ? '' : ' · désactivé'}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <ChevronDown size={14} />
                  </div>
                  {selectedSmtpAccount && (
                    <small className={selectedSmtpAccount.isEnabled ? 'campaign-field-help campaign-field-ok' : 'campaign-field-help'}>
                      {selectedSmtpAccount.isEnabled
                        ? `Envoi direct via ${selectedSmtpAccount.host} (plafond ${selectedSmtpAccount.dailyLimit}/j).`
                        : 'Ce compte SMTP est désactivé dans Comptes d’envoi.'}
                    </small>
                  )}
                  {!selectedSender && !selectedSmtpAccount && (
                    <small className="campaign-field-help campaign-field-ok">
                      {hasAutoRotatePool
                        ? `Rotation automatique active (${enabledSmtpCount ? `${enabledSmtpCount} compte(s) SMTP` : data?.envSmtp?.fromEmail ?? 'SMTP serveur'}). Ajoutez d’autres boîtes dans `
                        : 'Ajoutez un compte Gmail/Outlook/Mailjet ou Amazon SES dans '}
                      <Link href="/settings" style={{ color: '#0FA3B1', fontWeight: 700 }}>Comptes d’envoi</Link> pour augmenter votre volume quotidien.
                    </small>
                  )}
                </div>
              </div>
            </section>

            <section className="campaign-form-card card-surface">
              <div className="campaign-section-title"><div><span className="eyebrow text-teal">VÉRIFICATION AVANT ENVOI</span><h2>Diagnostic de délivrabilité</h2><p>Analyse du contenu et vérification DNS publics SPF, DMARC et MX. Le placement réel et DKIM ne sont pas garantis par un score.</p></div><ShieldCheck size={18} /></div>
              <button type="button" className="button-secondary" onClick={() => void checkDeliverability()} disabled={deliverabilityBusy}>{deliverabilityBusy ? <LoaderCircle size={14} /> : <ShieldCheck size={14} />} {deliverabilityBusy ? 'Analyse…' : 'Analyser cet e-mail'}</button>
              {deliverability?.analysis && <div className="campaign-deliverability-results"><strong>Score indicatif : {deliverability.analysis.score}/100 · {deliverability.analysis.grade}</strong><p>{deliverability.analysis.summary}</p>{deliverability.analysis.checks.map((check, i) => <p key={`${check.label}-${i}`}><b>{check.status === 'pass' ? '✓' : check.status === 'fail' ? '!' : '•'} {check.label}:</b> {check.detail}{check.suggestion ? ` — ${check.suggestion}` : ''}</p>)}{deliverability.senderDns && <><strong>DNS expéditeur · {deliverability.senderDns.domain}</strong><p>MX: {deliverability.senderDns.mx ? 'détecté' : 'absent/non vérifié'} · SPF: {deliverability.senderDns.spf ? 'détecté' : 'absent/non vérifié'} · DMARC: {deliverability.senderDns.dmarc ? 'détecté' : 'absent/non vérifié'}</p>{deliverability.senderDns.notes.map((note) => <p key={note}>{note}</p>)}</>}</div>}
            </section>

            <section className="campaign-form-card card-surface">
              <div className="campaign-section-title"><div><span className="eyebrow text-teal">02 · AUDIENCE</span><h2>Destinataires éligibles</h2><p>Seuls les contacts actifs avec consentement enregistré sont retenus.</p></div><Users size={18} /></div>
              <div className="campaign-audience-grid">
                <div className="form-field"><label htmlFor="campaign-audience">Audience</label><div className="campaign-select-wrap"><select id="campaign-audience" value={draft.audience.type} onChange={(event) => updateDraft('audience', event.target.value === 'list' ? { type: 'list', listId: data?.lists[0]?.id ?? '' } : event.target.value === 'segment' ? { type: 'segment', segmentId: data?.segments[0]?.id ?? '' } : { type: 'all' })}><option value="all">Tous les contacts éligibles</option><option value="list" disabled={!data?.lists.length}>Liste de contacts</option><option value="segment" disabled={!data?.segments.length}>Segment enregistré</option></select><ChevronDown size={14} /></div></div>
                {draft.audience.type === 'list' && <div className="form-field"><label htmlFor="campaign-list">Liste</label><div className="campaign-select-wrap"><select id="campaign-list" value={draft.audience.listId} onChange={(event) => updateDraft('audience', { type: 'list', listId: event.target.value })}>{(data?.lists ?? []).map((list) => <option key={list.id} value={list.id}>{list.name} · {list.memberCount} au total</option>)}</select><ChevronDown size={14} /></div></div>}
                {draft.audience.type === 'segment' && <div className="form-field"><label htmlFor="campaign-segment">Segment</label><div className="campaign-select-wrap"><select id="campaign-segment" value={draft.audience.segmentId} onChange={(event) => updateDraft('audience', { type: 'segment', segmentId: event.target.value })}>{(data?.segments ?? []).map((segment) => <option key={segment.id} value={segment.id}>{segment.name}</option>)}</select><ChevronDown size={14} /></div></div>}
              </div>
              <div className="campaign-audience-estimate"><span className="campaign-estimate-icon"><Users size={16} /></span><div><strong>{estimating ? 'Calcul des contacts…' : eligibleCount === null ? 'Estimation en attente' : eligibleCount.toLocaleString('fr-FR')}</strong><small>contacts actuellement éligibles</small></div><button type="button" className="campaign-icon-button" onClick={() => void getAudienceCount(draft.audience)} aria-label="Recalculer l’audience"><RefreshCw size={14} /></button></div>
              <p className="campaign-consent-note"><ShieldCheck size={14} /> Les contacts désinscrits, en rebond/plainte, les adresses de rôle et les fiches sans source/date de consentement sont exclus. Le statut est revérifié juste avant chaque envoi.</p>
            </section>

            <section className="campaign-form-card card-surface">
              <div className="campaign-section-title"><div><span className="eyebrow text-teal">03 · CORPS</span><h2>Blocs du message</h2><p>Blocs visuels ou HTML libre sécurisé (les scripts sont filtrés automatiquement) ; liens HTTPS recommandés.</p></div><FileText size={18} /></div>
              <div className="campaign-block-list">
                {draft.blocks.map((block, index) => <article className="campaign-block-card" key={block.id}>
                  <div className="campaign-block-head"><span className="campaign-block-index">{String(index + 1).padStart(2, '0')}</span><strong>{blockName(block.type)}</strong><div className="campaign-block-actions"><button type="button" disabled={index === 0} onClick={() => moveBlock(index, -1)} title="Monter" aria-label="Monter le bloc"><ArrowUp size={13} /></button><button type="button" disabled={index === draft.blocks.length - 1} onClick={() => moveBlock(index, 1)} title="Descendre" aria-label="Descendre le bloc"><ArrowDown size={13} /></button>{block.type !== 'footer' && block.type !== 'brand' && <button type="button" onClick={() => removeBlock(index)} title="Supprimer" aria-label="Supprimer le bloc"><Trash2 size={13} /></button>}</div></div>
                  {block.type === 'heading' && <><div className="form-field"><label htmlFor={`campaign-block-${block.id}`}>Titre</label><textarea id={`campaign-block-${block.id}`} rows={2} maxLength={600} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /></div><div className="campaign-style-controls"><label>Couleur du texte <input type="color" value={block.color ?? '#0b2a5b'} onChange={(event) => updateBlock(index, { color: event.target.value })} /></label><label>Alignement <select value={block.align ?? 'left'} onChange={(event) => updateBlock(index, { align: event.target.value as 'left' | 'center' | 'right' })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label><label>Taille (px) <input type="number" min={16} max={48} value={block.fontSize ?? 24} onChange={(event) => updateBlock(index, { fontSize: boundedStyleNumber(event.target.value, 16, 48, 24) })} /></label></div></>}
                  {block.type === 'paragraph' && <><div className="form-field"><label htmlFor={`campaign-block-${block.id}`}>Texte</label><textarea id={`campaign-block-${block.id}`} rows={4} maxLength={3000} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /></div><div className="campaign-style-controls"><label>Couleur du texte <input type="color" value={block.color ?? '#42536a'} onChange={(event) => updateBlock(index, { color: event.target.value })} /></label><label>Alignement <select value={block.align ?? 'left'} onChange={(event) => updateBlock(index, { align: event.target.value as 'left' | 'center' | 'right' })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label><label>Taille (px) <input type="number" min={12} max={32} value={block.fontSize ?? 16} onChange={(event) => updateBlock(index, { fontSize: boundedStyleNumber(event.target.value, 12, 32, 16) })} /></label></div></>}
                  {block.type === 'button' && <div className="campaign-button-fields"><div className="form-field"><label htmlFor={`campaign-button-text-${block.id}`}>Libellé</label><input id={`campaign-button-text-${block.id}`} maxLength={120} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /></div><div className="form-field"><label htmlFor={`campaign-button-url-${block.id}`}>Lien HTTPS · facultatif</label><input id={`campaign-button-url-${block.id}`} type="url" maxLength={2048} value={block.url} placeholder="https://…" onChange={(event) => updateBlock(index, { url: event.target.value })} /></div><label>Fond <input type="color" value={block.bgColor ?? '#0b2a5b'} onChange={(event) => updateBlock(index, { bgColor: event.target.value })} /></label><label>Texte <input type="color" value={block.textColor ?? '#ffffff'} onChange={(event) => updateBlock(index, { textColor: event.target.value })} /></label><label>Alignement <select value={block.align ?? 'center'} onChange={(event) => updateBlock(index, { align: event.target.value as 'left' | 'center' | 'right' })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label></div>}
                  {block.type === 'image' && <div className="campaign-image-fields"><div className="form-field"><label htmlFor={`campaign-img-file-${block.id}`}>Téléverser une image</label><input id={`campaign-img-file-${block.id}`} type="file" accept="image/jpeg,image/png,image/webp,image/gif" disabled={uploadingImageId === block.id} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadCampaignImage(index, file); event.currentTarget.value = ''; }} /><small>JPG, PNG, WebP ou GIF · 2 Mo maximum.</small>{uploadingImageId === block.id && <small>Envoi de l’image…</small>}</div><div className="form-field"><label htmlFor={`campaign-img-alt-${block.id}`}>Texte alternatif</label><input id={`campaign-img-alt-${block.id}`} maxLength={240} value={block.alt} onChange={(event) => updateBlock(index, { alt: event.target.value })} /></div><label>Largeur de l’image (%) <input type="number" min={20} max={100} value={block.widthPct ?? 100} onChange={(event) => updateBlock(index, { widthPct: boundedStyleNumber(event.target.value, 20, 100, 100) })} /></label><label>Alignement <select value={block.align ?? 'center'} onChange={(event) => updateBlock(index, { align: event.target.value as 'left' | 'center' | 'right' })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label><div className="form-field campaign-field-wide"><label htmlFor={`campaign-img-link-${block.id}`}>Lien au clic (facultatif, HTTPS)</label><input id={`campaign-img-link-${block.id}`} type="url" maxLength={2048} value={block.linkUrl ?? ''} placeholder="https://…" onChange={(event) => updateBlock(index, { linkUrl: event.target.value })} /></div><div className="form-field campaign-field-wide"><label htmlFor={`campaign-img-url-${block.id}`}>Ou utiliser une URL d’image HTTPS</label><input id={`campaign-img-url-${block.id}`} type="url" maxLength={2048} value={block.url} placeholder="https://…" onChange={(event) => updateBlock(index, { url: event.target.value })} /></div></div>}
                  {block.type === 'spacer' && <div className="form-field"><label htmlFor={`campaign-spacer-${block.id}`}>Hauteur (px) : {block.height} px</label><input id={`campaign-spacer-${block.id}`} type="range" min={8} max={96} step={4} value={block.height} onChange={(event) => updateBlock(index, { height: Number(event.target.value) })} /></div>}
                  {block.type === 'html' && <div className="form-field"><label htmlFor={`campaign-html-${block.id}`}>Code HTML libre <small>· scripts filtrés automatiquement</small></label><textarea id={`campaign-html-${block.id}`} className="tpl-code-editor" rows={7} maxLength={20000} spellCheck={false} value={block.html} onChange={(event) => updateBlock(index, { html: event.target.value })} /></div>}
                  {block.type === 'brand' && <><div className="form-field"><label htmlFor={`campaign-brand-${block.id}`}>Nom affiché dans l’en-tête</label><input id={`campaign-brand-${block.id}`} maxLength={80} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /></div><div className="campaign-style-controls"><label>Fond <input type="color" value={block.bgColor ?? '#0b2a5b'} onChange={(event) => updateBlock(index, { bgColor: event.target.value })} /></label><label>Texte <input type="color" value={block.color ?? '#ffffff'} onChange={(event) => updateBlock(index, { color: event.target.value })} /></label><label>Alignement <select value={block.align ?? 'left'} onChange={(event) => updateBlock(index, { align: event.target.value as 'left' | 'center' | 'right' })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label><label>Taille (px) <input type="number" min={10} max={32} value={block.fontSize ?? 18} onChange={(event) => updateBlock(index, { fontSize: boundedStyleNumber(event.target.value, 10, 32, 18) })} /></label><label>Marges haut/bas <input type="number" min={8} max={48} value={block.padding ?? 20} onChange={(event) => updateBlock(index, { padding: boundedStyleNumber(event.target.value, 8, 48, 20) })} /></label></div></>}
                  {block.type === 'footer' && <><div className="form-field"><label htmlFor={`campaign-footer-${block.id}`}>Texte légal du pied de page</label><textarea id={`campaign-footer-${block.id}`} rows={3} maxLength={1000} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /><small>Le lien de désinscription reste ajouté automatiquement et ne peut pas être supprimé.</small></div><div className="campaign-style-controls"><label>Fond <input type="color" value={block.bgColor ?? '#edf2f6'} onChange={(event) => updateBlock(index, { bgColor: event.target.value })} /></label><label>Texte <input type="color" value={block.color ?? '#728097'} onChange={(event) => updateBlock(index, { color: event.target.value })} /></label><label>Alignement <select value={block.align ?? 'left'} onChange={(event) => updateBlock(index, { align: event.target.value as 'left' | 'center' | 'right' })}><option value="left">Gauche</option><option value="center">Centré</option><option value="right">Droite</option></select></label><label>Taille (px) <input type="number" min={10} max={32} value={block.fontSize ?? 12} onChange={(event) => updateBlock(index, { fontSize: boundedStyleNumber(event.target.value, 10, 32, 12) })} /></label><label>Couleur du lien <input type="color" value={block.linkColor ?? '#0b2a5b'} onChange={(event) => updateBlock(index, { linkColor: event.target.value })} /></label><label>Marges haut/bas <input type="number" min={8} max={48} value={block.padding ?? 20} onChange={(event) => updateBlock(index, { padding: boundedStyleNumber(event.target.value, 8, 48, 20) })} /></label></div></>}
                  {block.type === 'divider' && <p className="campaign-divider-hint">Séparateur discret entre deux sections.</p>}
                </article>)}
              </div>
              <div className="campaign-add-blocks"><span>Ajouter :</span><button type="button" onClick={() => addBlock('heading')}><Plus size={12} /> Titre</button><button type="button" onClick={() => addBlock('paragraph')}><Plus size={12} /> Texte</button><button type="button" onClick={() => addBlock('button')}><Plus size={12} /> Bouton</button><button type="button" onClick={() => addBlock('image')}><Plus size={12} /> Image</button><button type="button" onClick={() => addBlock('html')}><Plus size={12} /> HTML libre</button><button type="button" onClick={() => addBlock('divider')}><Plus size={12} /> Séparateur</button></div>
              <div className="campaign-variables"><strong>Variables de personnalisation</strong><span>{PERSONALIZATION_FIELDS.map((field) => <code key={field.key}>{`{{${field.key}}}`}</code>)} · les données sont échappées avant insertion dans le message.</span></div>
            </section>
            {draftPreflightError && <p className="campaign-field-help campaign-validation-hint" role="status">{draftPreflightError}</p>}
            <div className="campaign-editor-actions"><button type="button" className="button-secondary" onClick={() => setView('library')}>Annuler</button><button type="button" className="button-secondary" onClick={() => void saveDraft()} disabled={saving || Boolean(draftPreflightError)}><Save size={14} /> Enregistrer le brouillon</button><button type="button" className="button-primary" onClick={() => { setLaunchOpen(true); setConfirmed(false); }} disabled={!canSend || Boolean(draftPreflightError) || eligibleCount === null || eligibleCount < 1}><Send size={14} /> Programmer / envoyer</button></div>
          </div>

          <aside className="campaign-preview-column">
            <section className="campaign-preview-panel card-surface">
              <div className="campaign-section-title"><div><span className="eyebrow text-teal">APERÇU</span><h2>Rendu du message</h2></div><Eye size={18} /></div>
              <div className="campaign-preview-inbox"><small>Objet</small><strong>{personalizePlainText(draft.subject || 'Objet de votre e-mail', sampleContact)}</strong><span>{personalizePlainText(draft.preheader || 'Pré-en-tête', sampleContact)}</span></div>
              <div className="campaign-preview-controls"><span>Données fictives</span><div><button type="button" className={!previewMobile ? 'active' : ''} onClick={() => setPreviewMobile(false)} aria-label="Aperçu bureau"><span>▭</span></button><button type="button" className={previewMobile ? 'active' : ''} onClick={() => setPreviewMobile(true)} aria-label="Aperçu mobile"><span>▯</span></button></div></div>
              <div className="campaign-sample-fields">{PERSONALIZATION_FIELDS.map((field) => <label key={field.key}><span>{field.label}</span><input value={sampleContact[field.key]} onChange={(event) => setSampleContact((current) => ({ ...current, [field.key]: event.target.value }))} /></label>)}</div>
              <div className={`campaign-preview-frame ${previewMobile ? 'campaign-preview-mobile' : ''}`}><iframe title="Aperçu de campagne" sandbox="" srcDoc={campaignPreview} /></div>
              <div className="campaign-preview-footnote"><Check size={13} /> Aperçu isolé. Le pixel, le lien de désinscription et les liens suivis sont ajoutés lors de l’envoi.</div>

            </section>
          </aside>
        </form>

        {launchOpen && <div className="campaign-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setLaunchOpen(false); }}>
          <section className="campaign-launch-modal card-surface" role="dialog" aria-modal="true" aria-labelledby="campaign-launch-title">
            <button type="button" className="campaign-modal-close" onClick={() => setLaunchOpen(false)} aria-label="Fermer"><X size={17} /></button>
            <span className="campaign-modal-icon"><Send size={19} /></span><span className="eyebrow text-teal">DERNIÈRE VÉRIFICATION</span><h2 id="campaign-launch-title">Programmer cette campagne</h2>
            <div className="campaign-launch-summary"><strong>{draft.name}</strong><span>{draft.subject}</span><small>{eligibleCount?.toLocaleString('fr-FR')} contact{eligibleCount === 1 ? '' : 's'} estimé{eligibleCount === 1 ? '' : 's'} · {selectedSmtpAccount ? selectedSmtpAccount.fromEmail : selectedSender ? selectedSender.email : 'Rotation automatique SMTP'}</small></div>
            <div className="campaign-schedule-choice"><label className={scheduleMode === 'now' ? 'selected' : ''}><input type="radio" name="campaign-schedule" checked={scheduleMode === 'now'} onChange={() => setScheduleMode('now')} /><span><Send size={15} /><strong>Envoyer dès que possible</strong><small>Envoi direct multi-comptes immédiat (sans domaine ni QStash requis).</small></span></label><label className={scheduleMode === 'later' ? 'selected' : ''}><input type="radio" name="campaign-schedule" checked={scheduleMode === 'later'} onChange={() => setScheduleMode('later')} /><span><CalendarClock size={15} /><strong>Programmer une date</strong><small>La préparation de l’audience commence immédiatement.</small></span></label></div>
            {scheduleMode === 'later' && <div className="form-field campaign-schedule-field"><label htmlFor="campaign-schedule-date">Date et heure · heure locale du navigateur</label><input id="campaign-schedule-date" type="datetime-local" min={dateTimeLocalMin()} value={scheduledLocal} onChange={(event) => setScheduledLocal(event.target.value)} /></div>}
            <div className="campaign-readiness-list">
              {globalChecks.filter((check) => check.required).map((check) => <div key={check.key} className={check.ready ? 'ready' : 'missing'}>{check.ready ? <CircleCheck size={14} /> : <CircleAlert size={14} />}<span>{check.label}</span></div>)}
              <div className={canSend ? 'ready' : 'missing'}>{canSend ? <CircleCheck size={14} /> : <CircleAlert size={14} />}<span>{selectedSmtpAccount ? `Compte SMTP ${selectedSmtpAccount.fromEmail} prêt` : 'Comptes SMTP actifs prêts (sans domaine requis)'}</span></div>
            </div>
            <label className="campaign-confirm-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>Je confirme l’audience et le contenu affichés. Un e-mail ne peut pas être rappelé après acceptation par le serveur SMTP.</span></label>
            <div className="campaign-modal-actions"><button type="button" className="button-secondary" onClick={() => setLaunchOpen(false)}>Retour</button><button type="button" className="button-primary" disabled={!canSend || !confirmed || saving || Boolean(draftPreflightError) || eligibleCount === null || eligibleCount < 1 || (scheduleMode === 'later' && !scheduledLocal)} onClick={() => void launchCampaign()}>{saving ? <><LoaderCircle size={14} className="campaign-spin" /> Envoi…</> : scheduleMode === 'now' ? <><Send size={14} /> Envoyer maintenant</> : <><CalendarClock size={14} /> Programmer</>}</button></div>
            {!canSend && <p className="campaign-modal-warning">Ajoutez au moins un compte Gmail, Outlook, Yahoo, Mailjet ou Amazon SES actif dans Comptes d’envoi.</p>}
          </section>
        </div>}
      </div>
    );
  }

  if (view === 'detail' && detail) {
    const statusCounts = detail.deliveryStats ?? {};
    const sending = detail.status === 'SENDING' || detail.status === 'SCHEDULED';
    const liveRow = live?.campaigns.find((c) => c.id === detail.id);
    const totalRec = liveRow?.totalRecipients ?? detail.totalRecipients ?? 0;
    const sentVal = liveRow?.sentCount ?? detail.sentCount ?? 0;
    const failedVal = liveRow?.failedCount ?? detail.failedCount ?? 0;
    const skippedVal = liveRow?.skippedCount ?? detail.skippedCount ?? 0;
    const remainingVal = liveRow?.remainingCount ?? detail.remainingCount ?? Math.max(0, totalRec - sentVal - failedVal - skippedVal);
    const pctVal = liveRow?.progressPct ?? detail.progressPct ?? (totalRec > 0 ? Math.min(100, Math.round(((totalRec - remainingVal) / totalRec) * 100)) : 0);
    const opensVal = liveRow?.opens ?? detail.opens ?? 0;
    const clicksVal = liveRow?.clicks ?? detail.clicks ?? 0;
    const statusVal = liveRow?.status ?? detail.status;
    const isLiveNow = statusVal === 'SENDING' || statusVal === 'SCHEDULED';
    return (
      <div className="page-wrap campaigns-page campaign-detail-page">
        <div className="campaign-detail-top"><button type="button" className="button-secondary button-small" onClick={() => setView('library')}><ArrowLeft size={14} /> Campagnes</button><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><a href={`/analytics?campaignId=${encodeURIComponent(detail.id)}`} className="button-secondary button-small"><BarChart3 size={13} /> Analyses détaillées</a><span className={`campaign-status campaign-status-${statusTone(statusVal)}`}>{statusLabel(statusVal)}</span></div></div>
        <div className="page-heading campaign-detail-heading"><div><div className="eyebrow text-teal"><span className="eyebrow-dot" /> SUIVI DE CAMPAGNE {isLiveNow ? '· EN DIRECT' : ''}</div><h1>{detail.name}</h1><p>{detail.subject} · {detail.sender?.email ?? 'Rotation automatique SMTP'}</p></div><div className="campaign-detail-actions">{sending && <button type="button" className="button-secondary" disabled={actionBusy} onClick={() => void runAction(detail.id, 'pause')}><Pause size={14} /> Mettre en pause</button>}{statusVal === 'PAUSED' && <button type="button" className="button-primary" disabled={actionBusy} onClick={() => void runAction(detail.id, 'resume')}><Play size={14} /> Reprendre</button>}{['SCHEDULED', 'SENDING', 'PAUSED'].includes(statusVal) && <button type="button" className="campaign-cancel-action" disabled={actionBusy || deleting} onClick={() => void runAction(detail.id, 'cancel')}><X size={14} /> Annuler</button>}<button type="button" className="campaign-cancel-action" disabled={actionBusy || deleting} onClick={() => requestDeleteCampaign({ id: detail.id, name: detail.name, status: statusVal, totalRecipients: totalRec, sentCount: sentVal })}><Trash2 size={14} /> Supprimer</button></div></div>
        {detail.lastError && <div className="campaign-error-banner"><CircleAlert size={15} /><span>{detail.lastError}</span></div>}
        {(isLiveNow || statusVal === 'PAUSED' || statusVal === 'COMPLETED') && totalRec > 0 && (
          <section className="dash-queue-panel card-surface" style={{ marginBottom: 16 }} aria-live="polite">
            <div className="dash-queue-head">
              <div>
                <div className="eyebrow text-teal">
                  <span className={`live-dot ${isLiveNow ? 'live-dot-pulse' : 'live-dot-muted'}`} />
                  {isLiveNow ? 'ENVOI EN TEMPS RÉEL' : statusVal === 'PAUSED' ? 'ENVOI EN PAUSE' : 'ENVOI TERMINÉ'}
                </div>
                <h2 className="live-tabular">{pctVal} % effectué · <LiveNumber value={sentVal} /> / {totalRec.toLocaleString('fr-FR')} accepté{sentVal > 1 ? 's' : ''}</h2>
              </div>
              <div className="dash-queue-hero-counter">
                <span className="dash-queue-hero-label">Restants</span>
                <strong className="dash-queue-hero-num"><LiveNumber value={remainingVal} /></strong>
                <span className="dash-queue-hero-sub live-tabular">
                  {live && isLiveNow ? `${live.sendingQueue.sentLast60s} e-mails/min` : failedVal > 0 ? `${failedVal} échec(s)` : 'Synchro temps réel'}
                </span>
              </div>
            </div>
            <div className="dash-progress-track">
              <div className="dash-progress-fill" style={{ width: `${pctVal}%` }} />
            </div>
          </section>
        )}
        <div className="campaign-metric-grid"><div className="campaign-metric-card card-surface"><span><Clock3 size={16} /></span><strong><LiveNumber value={remainingVal} /></strong><small>Restants à envoyer</small></div><div className="campaign-metric-card card-surface"><span><Send size={16} /></span><strong><LiveNumber value={sentVal} /></strong><small>Acceptés par SMTP</small></div><div className="campaign-metric-card card-surface"><span><Eye size={16} /></span><strong><LiveNumber value={opensVal} /></strong><small>Ouvertures observées</small></div><div className="campaign-metric-card card-surface"><span><BarChart3 size={16} /></span><strong><LiveNumber value={clicksVal} /></strong><small>Clics suivis</small></div></div>
        <div className="campaign-detail-grid"><section className="campaign-detail-card card-surface"><div className="campaign-section-title"><div><span className="eyebrow text-teal">RÉSULTATS</span><h2>État des destinataires</h2></div><Users size={18} /></div><div className="campaign-status-breakdown">{[['PENDING', 'En attente'], ['SENDING', 'En cours'], ['SENT', 'Acceptés'], ['FAILED', 'Échecs'], ['SKIPPED', 'Exclus'], ['BOUNCED', 'Rebonds'], ['COMPLAINED', 'Plaintes'], ['UNSUBSCRIBED', 'Désinscrits']].map(([key, label]) => <div key={key}><span>{label}</span><strong className="live-tabular">{statusCounts[key]?.count ?? detail.deliveryStatuses?.[key] ?? 0}</strong></div>)}</div><p className="campaign-detail-note">Les ouvertures peuvent être comptées plusieurs fois par des relais d’images et ne sont pas une mesure parfaite de lecture. Le statut « accepté » signifie que le serveur SMTP a accepté le message, pas qu’il a atteint la boîte de réception.</p></section>
          <section className="campaign-detail-card card-surface"><div className="campaign-section-title"><div><span className="eyebrow text-teal">PROGRAMMATION</span><h2>Historique de la file</h2></div><Clock3 size={18} /></div><div className="campaign-timeline"><div><span className="campaign-timeline-dot" /><div><strong>Audience prévue</strong><small>{formatDate(detail.snapshotAt ?? detail.createdAt)}</small></div><b>{totalRec.toLocaleString('fr-FR')}</b></div><div><span className="campaign-timeline-dot" /><div><strong>Envoi demandé</strong><small>{formatDate(detail.scheduledAt)}</small></div></div>{detail.jobs.slice(0, 4).map((job) => <div key={job.id}><span className={`campaign-timeline-dot ${job.status === 'FAILED' ? 'bad' : ''}`} /><div><strong>{job.kind === 'PREPARE' ? 'Préparation de l’audience' : 'Lot d’envoi'} · {statusLabel(job.status)}</strong><small>{formatDate(job.completedAt ?? job.runAt)}</small></div></div>)}</div></section></div>
        <section className="campaign-detail-card card-surface campaign-events-card"><div className="campaign-section-title"><div><span className="eyebrow text-teal">ACTIVITÉ</span><h2>Événements récents</h2></div><RefreshCw size={17} /></div>{detail.events.length ? <div className="campaign-events-list">{detail.events.map((event, index) => <div key={`${event.type}-${event.occurredAt}-${index}`}><span className={`campaign-event-icon event-${event.type.toLowerCase()}`}>{event.type === 'OPEN' ? <Eye size={13} /> : event.type === 'CLICK' ? <BarChart3 size={13} /> : event.type === 'BOUNCED' || event.type === 'COMPLAINED' ? <CircleAlert size={13} /> : <Check size={13} />}</span><div><strong>{event.type === 'OPEN' ? 'Ouverture observée' : event.type === 'CLICK' ? 'Clic suivi' : event.type === 'BOUNCED' ? 'Rebond reçu' : event.type === 'COMPLAINED' ? 'Plainte reçue' : event.type === 'UNSUBSCRIBED' ? 'Désinscription' : event.type === 'DELIVERED' ? 'Livraison signalée' : event.type === 'SENT' ? 'Accepté par SMTP' : event.type}</strong>{event.url && <small className="campaign-event-url">{event.url}</small>}</div><time>{formatDate(event.occurredAt)}</time></div>)}</div> : <div className="campaign-detail-empty"><Clock3 size={20} /><span>Aucun événement de suivi pour le moment.</span></div>}</section>
        {deleteModal}
      </div>
    );
  }

  return (
    <div className="page-wrap campaigns-page">
      <div className="page-heading campaigns-page-heading"><div><div className="eyebrow text-teal"><span className="eyebrow-dot" /> CAMPAGNES EN DIRECT</div><h1>Des campagnes maîtrisées.</h1><p>Préparez une audience consentie, programmez vos e-mails et suivez les envois en temps réel.</p></div><div className="heading-actions"><button type="button" className="button-primary" onClick={startNew} disabled={!data}><Plus size={15} /> Nouvelle campagne</button></div></div>
      {storageError && <div className="campaign-error-banner"><CircleAlert size={15} /><span>{storageError} La migration de campagne doit être appliquée avant d’utiliser cet écran.</span><button type="button" onClick={() => void loadWorkspace()}>Réessayer</button></div>}
      {data && <>
        <div className={`campaign-readiness-banner ${canSend ? 'campaign-ready' : 'campaign-blocked'}`}><div className="campaign-readiness-icon">{canSend ? <CircleCheck size={19} /> : <ShieldCheck size={19} />}</div><div className="campaign-readiness-copy"><strong>{canSend ? `Prêt à envoyer (${(live?.smtp.remainingToday ?? data.totalDailyCapacity ?? 0).toLocaleString('fr-FR')} restants / ${(live?.smtp.dailyCapacity ?? data.totalDailyCapacity ?? 0).toLocaleString('fr-FR')} e-mails/j).` : 'Ajoutez un compte e-mail pour commencer.'}</strong><span>{canSend ? 'Aucun domaine requis : rotation automatique multi-comptes SMTP active et suivi temps réel activé.' : 'Connectez Gmail, Outlook, Mailjet ou Amazon SES dans Comptes d’envoi.'}</span></div><div className="campaign-readiness-tags">{globalChecks.filter((check) => check.required).map((check) => <span key={check.key} className={check.ready ? 'ready' : 'missing'}>{check.ready ? <Check size={11} /> : <CircleAlert size={11} />}{check.label}</span>)}</div></div>
        <div className="campaign-top-metrics"><div className="campaign-metric-card card-surface"><span><FileText size={16} /></span><strong><LiveNumber value={data.campaigns.length} /></strong><small>Campagnes au total</small></div><div className="campaign-metric-card card-surface"><span><Clock3 size={16} /></span><strong><LiveNumber value={live?.sendingQueue.remainingActive ?? data.campaigns.reduce((sum, item) => sum + (item.remainingCount ?? 0), 0)} /></strong><small>Restants à envoyer (direct)</small></div><div className="campaign-metric-card card-surface"><span><Send size={16} /></span><strong><LiveNumber value={live?.totals.sentAll ?? data.campaigns.reduce((sum, item) => sum + item.sentCount, 0)} /></strong><small>Acceptés par SMTP</small></div><div className="campaign-metric-card card-surface"><span><Eye size={16} /></span><strong><LiveNumber value={live?.totals.opensAll ?? data.campaigns.reduce((sum, item) => sum + item.opens, 0)} /></strong><small>Ouvertures observées</small></div></div>
      </>}
      <div className="campaign-library-toolbar"><label className="campaign-search"><Search size={18} strokeWidth={2.2} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une campagne…" aria-label="Rechercher une campagne" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Effacer"><X size={15} /></button>}</label><label className="campaign-filter-select"><span>État</span><div className="campaign-select-wrap"><select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)}><option value="ALL">Tous</option><option value="DRAFT">Brouillons</option><option value="SCHEDULED">Programmées</option><option value="SENDING">En cours</option><option value="PAUSED">En pause</option><option value="COMPLETED">Terminées</option><option value="FAILED">Échecs</option><option value="CANCELLED">Annulées</option></select><ChevronDown size={15} /></div></label><span className="campaign-result-count">{filteredCampaigns.length} résultat{filteredCampaigns.length === 1 ? '' : 's'}</span></div>
      {loading || loadingDetail ? <div className="campaign-loading"><LoaderCircle size={18} className="campaign-spin" /> Chargement des campagnes…</div> : filteredCampaigns.length ? <div className="campaign-list">{filteredCampaigns.map((campaign) => {
        const liveRow = live?.campaigns.find((c) => c.id === campaign.id);
        const rem = liveRow?.remainingCount ?? campaign.remainingCount ?? 0;
        const pct = liveRow?.progressPct ?? campaign.progressPct ?? 0;
        const sent = liveRow?.sentCount ?? campaign.sentCount;
        const opens = liveRow?.opens ?? campaign.opens;
        const clicks = liveRow?.clicks ?? campaign.clicks;
        const st = liveRow?.status ?? campaign.status;
        const showBar = ['SCHEDULED', 'SENDING', 'PAUSED'].includes(st) && campaign.totalRecipients > 0;
        return <article className="campaign-row card-surface" key={campaign.id}>
        <div className="campaign-row-icon"><Mail size={18} /></div><div className="campaign-row-main"><div className="campaign-row-heading"><h2>{campaign.name}</h2><span className={`campaign-status campaign-status-${statusTone(st)}`}>{statusLabel(st)}</span>{rem > 0 && <span className="campaign-rem-pill live-tabular"><LiveNumber value={rem} /> restant{rem > 1 ? 's' : ''}</span>}</div><p>{campaign.subject || 'Objet à définir'} <span>·</span> {campaign.sender?.email || 'Rotation automatique SMTP'}</p>{showBar && <div className="dash-mini-track" style={{ margin: '7px 0 8px' }}><div className="dash-mini-fill" style={{ width: `${pct}%` }} /></div>}<div className="campaign-row-meta live-tabular"><span>{campaign.totalRecipients.toLocaleString('fr-FR')} destinataires</span><span><LiveNumber value={sent} /> acceptés</span><span><LiveNumber value={opens} /> ouvertures</span><span><LiveNumber value={clicks} /> clics</span>{campaign.scheduledAt && <span><CalendarClock size={12} /> {formatDate(campaign.scheduledAt)}</span>}</div>{campaign.lastError && <small className="campaign-row-error">{campaign.lastError}</small>}</div>
        <div className="campaign-row-actions">{st === 'DRAFT' && <button type="button" className="button-primary button-small" onClick={() => void openCampaign(campaign, 'edit')}><Pencil size={13} /> Modifier</button>}<button type="button" className="button-secondary button-small" onClick={() => void openCampaign(campaign, 'detail')}><BarChart3 size={13} /> Suivi</button><button type="button" className="campaign-delete-button" disabled={deleting} onClick={() => requestDeleteCampaign({ id: campaign.id, name: campaign.name, status: st, totalRecipients: campaign.totalRecipients, sentCount: sent })} title={st === 'DRAFT' ? 'Supprimer le brouillon' : 'Supprimer la campagne'} aria-label={`Supprimer ${campaign.name}`}><Trash2 size={14} /></button>{['SCHEDULED', 'SENDING'].includes(st) && <button type="button" className="campaign-icon-button" onClick={() => void runAction(campaign.id, 'pause')} title="Mettre en pause" aria-label="Mettre en pause"><Pause size={14} /></button>}{st === 'PAUSED' && <button type="button" className="campaign-icon-button" onClick={() => void runAction(campaign.id, 'resume')} title="Reprendre" aria-label="Reprendre"><Play size={14} /></button>}</div>
      </article>;
      })}</div> : <div className="campaign-empty card-surface"><span><Send size={23} /></span><h2>{data?.campaigns.length ? 'Aucune campagne correspondante' : 'Votre première campagne commence ici'}</h2><p>{data?.campaigns.length ? 'Modifiez les filtres ou la recherche.' : 'Choisissez un modèle et une audience. Aucun domaine requis : envoyez immédiatement depuis un ou plusieurs comptes SMTP.'}</p>{data?.campaigns.length ? <button type="button" className="button-secondary button-small" onClick={() => { setQuery(''); setFilterStatus('ALL'); }}>Effacer les filtres</button> : <button type="button" className="button-primary" onClick={startNew}><Plus size={15} /> Créer une campagne</button>}</div>}
      {data?.warmup?.enabled && <p className="campaign-warmup-note"><ShieldCheck size={14} /> Le warm-up est activé : plafond horaire actuel {data.warmup.hourlyLimit.toLocaleString('fr-FR')} envoi(s). Les plafonds sont réservés atomiquement avant chaque tentative SMTP.</p>}
      {deleteModal}
    </div>
  );
}
