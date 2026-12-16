'use client';

import Link from 'next/link';
import { FormEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Eye,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Mail,
  Minus,
  Monitor,
  MoveVertical,
  MousePointerClick,
  Pencil,
  Plus,
  Redo2,
  Save,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BUILT_IN_TEMPLATES,
  HTML_SNIPPETS,
  PERSONALIZATION_FIELDS,
  SAMPLE_CONTACT,
  personalizePlainText,
  renderTemplatePreviewHtml,
  type BlockAlign,
  type EmailTemplate,
  type EmailTemplateBlock,
  type TemplateContact,
} from '@/lib/email/templates';

type TemplateDraft = Pick<EmailTemplate, 'name' | 'category' | 'description' | 'subject' | 'preheader' | 'blocks'>;
type WorkspaceView = 'library' | 'editor';
type PreviewMode = 'desktop' | 'mobile' | 'code';

const SWATCHES = ['#0B2A5B', '#0FA3B1', '#162b47', '#0c6d45', '#b4232c', '#ffffff'];

const newBlockId = () =>
  globalThis.crypto?.randomUUID?.() ?? `block-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function emptyDraft(): TemplateDraft {
  return {
    name: 'Nouveau modèle',
    category: 'Général',
    description: '',
    subject: 'Un message de l’équipe Assurialis',
    preheader: 'Découvrez nos informations et conseils personnalisés.',
    blocks: [
      { id: newBlockId(), type: 'heading', text: 'Bonjour {{prenom}},', color: '#0B2A5B', align: 'left' },
      { id: newBlockId(), type: 'paragraph', text: 'Rédigez votre message ici ou ajoutez un bloc HTML libre pour créer un design sur mesure.', color: '#334e6b', align: 'left' },
      { id: newBlockId(), type: 'button', text: 'En savoir plus', url: '', bgColor: '#0B2A5B', textColor: '#ffffff', align: 'left' },
    ],
  };
}

function toDraft(template: EmailTemplate): TemplateDraft {
  return {
    name: template.name,
    category: template.category,
    description: template.description,
    subject: template.subject,
    preheader: template.preheader,
    blocks: template.blocks.map((block) => ({ ...block })) as EmailTemplateBlock[],
  };
}

function blockLabel(type: EmailTemplateBlock['type']) {
  switch (type) {
    case 'heading': return 'Titre';
    case 'paragraph': return 'Texte';
    case 'button': return 'Bouton';
    case 'image': return 'Image';
    case 'spacer': return 'Espace';
    case 'html': return 'HTML libre';
    default: return 'Séparateur';
  }
}

export function EmailTemplatesWorkspace() {
  const [templates, setTemplates] = useState<EmailTemplate[]>(BUILT_IN_TEMPLATES);
  const [view, setView] = useState<WorkspaceView>('library');
  const [draft, setDraft] = useState<TemplateDraft>(emptyDraft);
  const [past, setPast] = useState<TemplateDraft[]>([]);
  const [future, setFuture] = useState<TemplateDraft[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [storageMessage, setStorageMessage] = useState('');
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [previewMode, setPreviewMode] = useState<PreviewMode>('desktop');
  const [sampleContact, setSampleContact] = useState<TemplateContact>(SAMPLE_CONTACT);
  const [copiedCode, setCopiedCode] = useState(false);
  const historyTimerRef = useRef<number | null>(null);
  const pendingSnapshotRef = useRef<TemplateDraft | null>(null);

  function commitDraft(updater: (current: TemplateDraft) => TemplateDraft, immediateHistory = false) {
    setDraft((current) => {
      if (immediateHistory) {
        if (historyTimerRef.current) {
          window.clearTimeout(historyTimerRef.current);
          historyTimerRef.current = null;
        }
        setPast((h) => [...h.slice(-24), current]);
        setFuture([]);
        pendingSnapshotRef.current = null;
      } else {
        if (!pendingSnapshotRef.current) pendingSnapshotRef.current = current;
        if (historyTimerRef.current) window.clearTimeout(historyTimerRef.current);
        historyTimerRef.current = window.setTimeout(() => {
          const snap = pendingSnapshotRef.current;
          if (snap) {
            setPast((h) => [...h.slice(-24), snap]);
            setFuture([]);
          }
          pendingSnapshotRef.current = null;
          historyTimerRef.current = null;
        }, 450);
      }
      return updater(current);
    });
  }

  function undo() {
    if (past.length === 0) return;
    const previous = past[past.length - 1]!;
    setPast((h) => h.slice(0, -1));
    setFuture((f) => [draft, ...f.slice(0, 24)]);
    setDraft(previous);
  }

  function redo() {
    if (future.length === 0) return;
    const next = future[0]!;
    setFuture((f) => f.slice(1));
    setPast((h) => [...h.slice(-24), draft]);
    setDraft(next);
  }

  async function loadTemplates() {
    setLoading(true);
    setLoadError('');
    try {
      const response = await fetch('/api/templates', { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Impossible de charger les modèles.');
      setTemplates(Array.isArray(data.templates) ? (data.templates as EmailTemplate[]) : BUILT_IN_TEMPLATES);
      setStorageAvailable(data.storageAvailable !== false);
      setStorageMessage(typeof data.storageMessage === 'string' ? data.storageMessage : '');
    } catch (error) {
      setTemplates(BUILT_IN_TEMPLATES);
      setStorageAvailable(false);
      setLoadError(error instanceof Error ? error.message : 'Impossible de charger les modèles.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTemplates();
    return () => {
      if (historyTimerRef.current) window.clearTimeout(historyTimerRef.current);
    };
  }, []);

  const categories = useMemo(
    () => Array.from(new Set(templates.map((template) => template.category))).sort((a, b) => a.localeCompare(b, 'fr')),
    [templates],
  );

  const filteredTemplates = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('fr');
    return templates.filter((template) => {
      const matchesCategory = category === 'all' || template.category === category;
      const matchesQuery =
        !needle ||
        [template.name, template.category, template.description, template.subject].some((value) =>
          value.toLocaleLowerCase('fr').includes(needle),
        );
      return matchesCategory && matchesQuery;
    });
  }, [templates, query, category]);

  // Deferred preview keeps editing at silky 60 FPS even with huge HTML blocks
  const deferredDraft = useDeferredValue(draft);
  const deferredContact = useDeferredValue(sampleContact);
  const previewHtml = useMemo(
    () => renderTemplatePreviewHtml(deferredDraft, deferredContact),
    [deferredDraft, deferredContact],
  );

  function startNew(withHtml = false) {
    const initial = emptyDraft();
    if (withHtml) {
      initial.name = 'Modèle HTML sur mesure';
      initial.blocks = [
        { id: newBlockId(), type: 'html', html: HTML_SNIPPETS[0]!.html },
        { id: newBlockId(), type: 'html', html: HTML_SNIPPETS[3]!.html },
      ];
    }
    setDraft(initial);
    setPast([]);
    setFuture([]);
    setEditingId(null);
    setReadOnly(false);
    setSaveError('');
    setView('editor');
  }

  function openTemplate(template: EmailTemplate, mode: 'preview' | 'edit' | 'duplicate') {
    const nextDraft = toDraft(template);
    setPast([]);
    setFuture([]);
    setSaveError('');
    if (mode === 'preview') {
      setDraft(nextDraft);
      setEditingId(null);
      setReadOnly(true);
    } else if (mode === 'edit' && !template.isBuiltin) {
      setDraft(nextDraft);
      setEditingId(template.id);
      setReadOnly(false);
    } else {
      setDraft({ ...nextDraft, name: `Copie de ${template.name}` });
      setEditingId(null);
      setReadOnly(false);
    }
    setView('editor');
  }

  function updateDraft<K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) {
    commitDraft((current) => ({ ...current, [key]: value }));
  }

  function updateBlock(index: number, patch: Partial<EmailTemplateBlock>, immediate = false) {
    commitDraft(
      (current) => ({
        ...current,
        blocks: current.blocks.map((block, blockIndex) =>
          blockIndex === index ? ({ ...block, ...patch } as EmailTemplateBlock) : block,
        ),
      }),
      immediate,
    );
  }

  function moveBlock(index: number, direction: -1 | 1) {
    commitDraft((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.blocks.length) return current;
      const blocks = [...current.blocks];
      [blocks[index], blocks[target]] = [blocks[target]!, blocks[index]!];
      return { ...current, blocks };
    }, true);
  }

  function duplicateBlock(index: number) {
    commitDraft((current) => {
      const original = current.blocks[index];
      if (!original) return current;
      const copy = { ...original, id: newBlockId() } as EmailTemplateBlock;
      const blocks = [...current.blocks];
      blocks.splice(index + 1, 0, copy);
      return { ...current, blocks };
    }, true);
    toast.success('Bloc dupliqué');
  }

  function addBlock(type: EmailTemplateBlock['type']) {
    let block: EmailTemplateBlock;
    if (type === 'heading') block = { id: newBlockId(), type, text: 'Votre titre accrocheur', color: '#0B2A5B', align: 'left' };
    else if (type === 'paragraph') block = { id: newBlockId(), type, text: 'Rédigez votre paragraphe ici.', color: '#334e6b', align: 'left' };
    else if (type === 'button') block = { id: newBlockId(), type, text: 'Découvrir', url: 'https://', bgColor: '#0B2A5B', textColor: '#ffffff', align: 'left' };
    else if (type === 'image') block = { id: newBlockId(), type, url: '', alt: 'Visuel Assurialis', linkUrl: '', widthPct: 100, align: 'center' };
    else if (type === 'spacer') block = { id: newBlockId(), type, height: 24 };
    else if (type === 'html') block = { id: newBlockId(), type, html: HTML_SNIPPETS[0]!.html };
    else block = { id: newBlockId(), type };
    commitDraft((current) => ({ ...current, blocks: [...current.blocks, block] }), true);
  }

  function removeBlock(index: number) {
    commitDraft((current) => ({ ...current, blocks: current.blocks.filter((_, i) => i !== index) }), true);
  }

  function insertVariableIntoBlock(index: number, token: string) {
    const block = draft.blocks[index];
    if (!block) return;
    if (block.type === 'heading' || block.type === 'paragraph') {
      updateBlock(index, { text: `${block.text}${block.text.endsWith(' ') || !block.text ? '' : ' '}{{${token}}}` }, true);
    } else if (block.type === 'html') {
      updateBlock(index, { html: `${block.html}{{${token}}}` }, true);
    }
  }

  function applySnippetToHtmlBlock(index: number, html: string) {
    updateBlock(index, { html }, true);
    toast.success('Snippet HTML inséré ! Modifiez-le librement.');
  }

  async function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || !storageAvailable || saving) return;
    setSaving(true);
    setSaveError('');
    const url = editingId ? `/api/templates/${editingId}` : '/api/templates';
    try {
      const response = await fetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Impossible d’enregistrer le modèle.');
      await loadTemplates();
      setView('library');
      toast.success(editingId ? 'Modèle mis à jour.' : 'Modèle enregistré.');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Impossible d’enregistrer le modèle.';
      setSaveError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteTemplate(template: EmailTemplate) {
    if (template.isBuiltin) return;
    if (!window.confirm(`Supprimer le modèle « ${template.name} » ? Cette action est définitive.`)) return;
    try {
      const response = await fetch(`/api/templates/${template.id}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Impossible de supprimer le modèle.');
      setTemplates((current) => current.filter((item) => item.id !== template.id));
      toast.success('Modèle supprimé.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Impossible de supprimer le modèle.');
    }
  }

  async function copyGeneratedHtml() {
    try {
      await navigator.clipboard.writeText(previewHtml);
      setCopiedCode(true);
      toast.success('HTML complet copié dans le presse-papiers !');
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      toast.error('Impossible de copier automatiquement.');
    }
  }

  function updateSampleContact(key: keyof TemplateContact, value: string) {
    setSampleContact((current) => ({ ...current, [key]: value }));
  }

  if (view === 'editor') {
    return (
      <div className="workspace-stack tpl-studio">
        <header className="tpl-studio-topbar">
          <div className="tpl-studio-topbar-left">
            <button type="button" className="button-secondary" onClick={() => setView('library')}>
              <ArrowLeft size={15} /> Bibliothèque
            </button>
            <div className="tpl-studio-title">
              <span className="eyebrow text-teal">
                {readOnly ? 'MODE APERÇU' : editingId ? 'ÉDITION DU MODÈLE' : 'NOUVEAU MODÈLE'}
              </span>
              <h1>{readOnly ? draft.name : editingId ? 'Éditeur de modèle' : 'Créer un modèle'}</h1>
            </div>
          </div>

          <div className="tpl-studio-topbar-actions">
            {!readOnly && (
              <div className="tpl-undo-group" role="group" aria-label="Historique">
                <button type="button" className="tpl-icon-btn" onClick={undo} disabled={past.length === 0} title="Annuler">
                  <Undo2 size={16} />
                </button>
                <button type="button" className="tpl-icon-btn" onClick={redo} disabled={future.length === 0} title="Rétablir">
                  <Redo2 size={16} />
                </button>
              </div>
            )}
            {readOnly ? (
              <button
                type="button"
                className="button-primary"
                onClick={() => openTemplate({ ...draft, id: 'preview-copy', isBuiltin: true }, 'duplicate')}
              >
                <Copy size={15} /> Dupliquer pour modifier
              </button>
            ) : (
              <button type="submit" form="template-editor-form" className="button-primary" disabled={saving || !storageAvailable}>
                {saving ? <LoaderCircle size={15} className="campaign-spin" /> : <Save size={15} />}
                {saving ? 'Enregistrement…' : 'Enregistrer le modèle'}
              </button>
            )}
          </div>
        </header>

        {!storageAvailable && (
          <div className="tpl-alert-warn">
            <FileText size={17} />
            <span>{storageMessage || 'Les modèles intégrés restent consultables, mais la sauvegarde nécessite la base Supabase.'}</span>
          </div>
        )}
        {saveError && (
          <div className="contact-form-error" role="alert">
            <X size={16} />
            <span>{saveError}</span>
          </div>
        )}

        <form id="template-editor-form" onSubmit={saveTemplate} className="tpl-studio-grid">
          {/* LEFT COLUMN — METADATA + BLOCK BUILDER */}
          <div className="tpl-editor-col">
            <section className="tpl-panel card-surface">
              <div className="tpl-panel-head">
                <div>
                  <span className="eyebrow text-teal">01 · PARAMÈTRES</span>
                  <h2>Informations du modèle</h2>
                </div>
                <Mail size={19} />
              </div>
              <div className="tpl-meta-grid">
                <div className="form-field">
                  <label htmlFor="template-name">Nom du modèle <span className="required-star">*</span></label>
                  <input id="template-name" required maxLength={120} disabled={readOnly} value={draft.name} onChange={(e) => updateDraft('name', e.target.value)} />
                </div>
                <div className="form-field">
                  <label htmlFor="template-category">Catégorie <span className="required-star">*</span></label>
                  <input id="template-category" required maxLength={60} disabled={readOnly} value={draft.category} onChange={(e) => updateDraft('category', e.target.value)} />
                </div>
                <div className="form-field form-span-2">
                  <label htmlFor="template-subject">Objet de l’e-mail <span className="required-star">*</span></label>
                  <input id="template-subject" required maxLength={255} disabled={readOnly} value={draft.subject} placeholder="Ex. Un foyer serein, ça se prépare" onChange={(e) => updateDraft('subject', e.target.value)} />
                </div>
                <div className="form-field form-span-2">
                  <label htmlFor="template-preheader">Pré-en-tête <span className="field-hint">(visible juste après l’objet)</span></label>
                  <input id="template-preheader" maxLength={255} disabled={readOnly} value={draft.preheader} placeholder="Une courte phrase accrocheuse…" onChange={(e) => updateDraft('preheader', e.target.value)} />
                </div>
                <div className="form-field form-span-2">
                  <label htmlFor="template-description">Description interne <span className="field-hint">(facultatif)</span></label>
                  <input id="template-description" maxLength={280} disabled={readOnly} value={draft.description} placeholder="À quoi sert ce modèle ?" onChange={(e) => updateDraft('description', e.target.value)} />
                </div>
              </div>
            </section>

            <section className="tpl-panel card-surface">
              <div className="tpl-panel-head">
                <div>
                  <span className="eyebrow text-teal">02 · BLOCS &amp; HTML LIBRE</span>
                  <h2>Corps du message ({draft.blocks.length} bloc{draft.blocks.length > 1 ? 's' : ''})</h2>
                  <p>Ajoutez librement du texte, des images, des boutons ou du code <strong>HTML personnalisé</strong>.</p>
                </div>
                <Sparkles size={19} />
              </div>

              {!readOnly && (
                <div className="tpl-palette" aria-label="Ajouter un bloc">
                  <button type="button" className="tpl-palette-btn tpl-palette-html" onClick={() => addBlock('html')}>
                    <Code2 size={17} /> <span>HTML libre</span>
                  </button>
                  <button type="button" className="tpl-palette-btn" onClick={() => addBlock('heading')}>
                    <Type size={16} /> <span>Titre</span>
                  </button>
                  <button type="button" className="tpl-palette-btn" onClick={() => addBlock('paragraph')}>
                    <FileText size={16} /> <span>Texte</span>
                  </button>
                  <button type="button" className="tpl-palette-btn" onClick={() => addBlock('button')}>
                    <MousePointerClick size={16} /> <span>Bouton</span>
                  </button>
                  <button type="button" className="tpl-palette-btn" onClick={() => addBlock('image')}>
                    <ImageIcon size={16} /> <span>Image</span>
                  </button>
                  <button type="button" className="tpl-palette-btn" onClick={() => addBlock('spacer')}>
                    <MoveVertical size={16} /> <span>Espace</span>
                  </button>
                  <button type="button" className="tpl-palette-btn" onClick={() => addBlock('divider')}>
                    <Minus size={16} /> <span>Ligne</span>
                  </button>
                </div>
              )}

              <div className="tpl-block-list">
                {draft.blocks.map((block, index) => (
                  <article className={`tpl-block-card tpl-block-${block.type}`} key={block.id}>
                    <div className="tpl-block-head">
                      <div className="tpl-block-title">
                        <span className="tpl-block-idx">{String(index + 1).padStart(2, '0')}</span>
                        <span className={`tpl-block-pill pill-type-${block.type}`}>{blockLabel(block.type)}</span>
                      </div>
                      {!readOnly && (
                        <div className="tpl-block-tools">
                          <button type="button" title="Monter" aria-label="Monter le bloc" disabled={index === 0} onClick={() => moveBlock(index, -1)}>
                            <ArrowUp size={14} />
                          </button>
                          <button type="button" title="Descendre" aria-label="Descendre le bloc" disabled={index === draft.blocks.length - 1} onClick={() => moveBlock(index, 1)}>
                            <ArrowDown size={14} />
                          </button>
                          <button type="button" title="Dupliquer" aria-label="Dupliquer le bloc" onClick={() => duplicateBlock(index)}>
                            <Copy size={14} />
                          </button>
                          <button type="button" className="tpl-tool-danger" title="Supprimer" aria-label="Supprimer le bloc" onClick={() => removeBlock(index)}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    {(block.type === 'heading' || block.type === 'paragraph') && (
                      <div className="tpl-block-body">
                        {!readOnly && (
                          <div className="tpl-inline-toolbar">
                            <div className="tpl-var-pills">
                              {PERSONALIZATION_FIELDS.map((f) => (
                                <button key={f.key} type="button" className="tpl-var-chip" onClick={() => insertVariableIntoBlock(index, f.key)}>
                                  + {`{{${f.key}}}`}
                                </button>
                              ))}
                            </div>
                            <div className="tpl-style-controls">
                              {(['left', 'center', 'right'] as BlockAlign[]).map((a) => (
                                <button
                                  key={a}
                                  type="button"
                                  className={`tpl-align-btn ${(block.align ?? 'left') === a ? 'is-active' : ''}`}
                                  onClick={() => updateBlock(index, { align: a }, true)}
                                  title={`Aligner ${a === 'left' ? 'à gauche' : a === 'center' ? 'au centre' : 'à droite'}`}
                                >
                                  {a === 'left' ? <AlignLeft size={14} /> : a === 'center' ? <AlignCenter size={14} /> : <AlignRight size={14} />}
                                </button>
                              ))}
                              <input
                                type="color"
                                className="tpl-color-picker"
                                value={block.color || (block.type === 'heading' ? '#0B2A5B' : '#334e6b')}
                                onChange={(e) => updateBlock(index, { color: e.target.value })}
                                title="Couleur du texte"
                              />
                            </div>
                          </div>
                        )}
                        <div className="form-field">
                          <textarea
                            id={`block-${block.id}`}
                            rows={block.type === 'heading' ? 2 : 4}
                            maxLength={block.type === 'heading' ? 600 : 3000}
                            disabled={readOnly}
                            value={block.text}
                            onChange={(e) => updateBlock(index, { text: e.target.value })}
                          />
                        </div>
                      </div>
                    )}

                    {block.type === 'button' && (
                      <div className="tpl-block-body">
                        <div className="tpl-two-cols">
                          <div className="form-field">
                            <label htmlFor={`btn-lbl-${block.id}`}>Texte du bouton</label>
                            <input id={`btn-lbl-${block.id}`} required maxLength={120} disabled={readOnly} value={block.text} onChange={(e) => updateBlock(index, { text: e.target.value })} />
                          </div>
                          <div className="form-field">
                            <label htmlFor={`btn-url-${block.id}`}>Lien HTTPS</label>
                            <input id={`btn-url-${block.id}`} type="url" maxLength={2048} disabled={readOnly} value={block.url} placeholder="https://…" onChange={(e) => updateBlock(index, { url: e.target.value })} />
                          </div>
                        </div>
                        {!readOnly && (
                          <div className="tpl-inline-toolbar">
                            <div className="tpl-swatch-row">
                              <span>Fond :</span>
                              {SWATCHES.slice(0, 5).map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  className={`tpl-swatch ${((block.bgColor || '#0B2A5B').toLowerCase() === hex.toLowerCase()) ? 'is-active' : ''}`}
                                  style={{ background: hex }}
                                  onClick={() => updateBlock(index, { bgColor: hex }, true)}
                                  aria-label={`Couleur ${hex}`}
                                />
                              ))}
                              <input
                                type="color"
                                className="tpl-color-picker"
                                value={block.bgColor || '#0B2A5B'}
                                onChange={(e) => updateBlock(index, { bgColor: e.target.value })}
                                title="Couleur de fond personnalisée"
                              />
                              <span style={{ marginLeft: 8 }}>Texte :</span>
                              <input
                                type="color"
                                className="tpl-color-picker"
                                value={block.textColor || '#ffffff'}
                                onChange={(e) => updateBlock(index, { textColor: e.target.value })}
                                title="Couleur du texte"
                              />
                            </div>
                            <div className="tpl-style-controls">
                              {(['left', 'center', 'right'] as BlockAlign[]).map((a) => (
                                <button
                                  key={a}
                                  type="button"
                                  className={`tpl-align-btn ${(block.align ?? 'left') === a ? 'is-active' : ''}`}
                                  onClick={() => updateBlock(index, { align: a }, true)}
                                >
                                  {a === 'left' ? <AlignLeft size={14} /> : a === 'center' ? <AlignCenter size={14} /> : <AlignRight size={14} />}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {block.type === 'image' && (
                      <div className="tpl-block-body">
                        <div className="tpl-two-cols">
                          <div className="form-field form-span-2">
                            <label htmlFor={`img-url-${block.id}`}>URL de l’image (HTTPS)</label>
                            <input id={`img-url-${block.id}`} type="url" maxLength={2048} disabled={readOnly} value={block.url} placeholder="https://exemple.com/banniere.jpg" onChange={(e) => updateBlock(index, { url: e.target.value })} />
                          </div>
                          <div className="form-field">
                            <label htmlFor={`img-alt-${block.id}`}>Texte alternatif (alt)</label>
                            <input id={`img-alt-${block.id}`} maxLength={240} disabled={readOnly} value={block.alt} placeholder="Description de l’image" onChange={(e) => updateBlock(index, { alt: e.target.value })} />
                          </div>
                          <div className="form-field">
                            <label htmlFor={`img-link-${block.id}`}>Lien au clic <span className="field-hint">(facultatif)</span></label>
                            <input id={`img-link-${block.id}`} type="url" maxLength={2048} disabled={readOnly} value={block.linkUrl ?? ''} placeholder="https://…" onChange={(e) => updateBlock(index, { linkUrl: e.target.value })} />
                          </div>
                        </div>
                        {!readOnly && (
                          <div className="tpl-inline-toolbar">
                            <label className="tpl-slider-field">
                              <span>Largeur : <strong>{block.widthPct ?? 100}%</strong></span>
                              <input type="range" min={20} max={100} value={block.widthPct ?? 100} onChange={(e) => updateBlock(index, { widthPct: Number(e.target.value) })} />
                            </label>
                            <div className="tpl-style-controls">
                              {(['left', 'center', 'right'] as BlockAlign[]).map((a) => (
                                <button
                                  key={a}
                                  type="button"
                                  className={`tpl-align-btn ${(block.align ?? 'center') === a ? 'is-active' : ''}`}
                                  onClick={() => updateBlock(index, { align: a }, true)}
                                >
                                  {a === 'left' ? <AlignLeft size={14} /> : a === 'center' ? <AlignCenter size={14} /> : <AlignRight size={14} />}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {block.type === 'spacer' && (
                      <div className="tpl-block-body">
                        <label className="tpl-slider-field">
                          <span>Hauteur de l’espace vertical : <strong>{block.height} px</strong></span>
                          <input type="range" min={8} max={96} step={4} disabled={readOnly} value={block.height} onChange={(e) => updateBlock(index, { height: Number(e.target.value) })} />
                        </label>
                      </div>
                    )}

                    {block.type === 'html' && (
                      <div className="tpl-block-body">
                        {!readOnly && (
                          <div className="tpl-html-toolbar">
                            <div className="tpl-snippet-row">
                              <span className="tpl-snippet-label">Exemples rapides :</span>
                              {HTML_SNIPPETS.map((s) => (
                                <button
                                  key={s.key}
                                  type="button"
                                  className="tpl-snippet-btn"
                                  title={s.description}
                                  onClick={() => applySnippetToHtmlBlock(index, s.html)}
                                >
                                  {s.label}
                                </button>
                              ))}
                            </div>
                            <div className="tpl-var-pills">
                              {PERSONALIZATION_FIELDS.map((f) => (
                                <button key={f.key} type="button" className="tpl-var-chip" onClick={() => insertVariableIntoBlock(index, f.key)}>
                                  + {`{{${f.key}}}`}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <textarea
                          className="tpl-code-editor"
                          rows={10}
                          maxLength={20000}
                          disabled={readOnly}
                          spellCheck={false}
                          value={block.html}
                          placeholder="<div style='padding:16px;background:#f0fbfc'>Votre HTML personnalisé…</div>"
                          onChange={(e) => updateBlock(index, { html: e.target.value })}
                        />
                        <div className="tpl-html-meta">
                          <span>{block.html.length.toLocaleString('fr-FR')} / 20 000 caractères</span>
                          <span>CSS en ligne, tableaux, liens HTTPS et variables pris en charge · balises &lt;script&gt; filtrées automatiquement</span>
                        </div>
                      </div>
                    )}

                    {block.type === 'divider' && (
                      <p className="tpl-divider-hint">Ligne horizontale de séparation propre entre deux sections.</p>
                    )}
                  </article>
                ))}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN — STICKY LIVE PREVIEW */}
          <aside className="tpl-preview-col">
            <section className="tpl-preview-card card-surface">
              <div className="tpl-panel-head">
                <div>
                  <span className="eyebrow text-teal">APERÇU EN DIRECT</span>
                  <h2>Rendu du message</h2>
                </div>
                <div className="tpl-mode-switch" role="tablist">
                  <button type="button" className={previewMode === 'desktop' ? 'is-active' : ''} onClick={() => setPreviewMode('desktop')} title="Ordinateur (600px)">
                    <Monitor size={15} /> Bureau
                  </button>
                  <button type="button" className={previewMode === 'mobile' ? 'is-active' : ''} onClick={() => setPreviewMode('mobile')} title="Mobile (375px)">
                    <Smartphone size={15} /> Mobile
                  </button>
                  <button type="button" className={previewMode === 'code' ? 'is-active' : ''} onClick={() => setPreviewMode('code')} title="Voir le HTML généré">
                    <Code2 size={15} /> HTML
                  </button>
                </div>
              </div>

              <div className="tpl-inbox-sim">
                <div className="tpl-inbox-row">
                  <span className="tpl-inbox-label">Objet</span>
                  <strong>{personalizePlainText(draft.subject || 'Objet de votre e-mail', sampleContact)}</strong>
                </div>
                <div className="tpl-inbox-row">
                  <span className="tpl-inbox-label">Pré-en-tête</span>
                  <small>{personalizePlainText(draft.preheader || '—', sampleContact)}</small>
                </div>
              </div>

              <div className="tpl-sample-bar">
                {PERSONALIZATION_FIELDS.map((field) => (
                  <label key={field.key}>
                    <span>{field.label}</span>
                    <input
                      value={sampleContact[field.key]}
                      onChange={(e) => updateSampleContact(field.key, e.target.value)}
                    />
                  </label>
                ))}
              </div>

              {previewMode === 'code' ? (
                <div className="tpl-code-preview-wrap">
                  <button type="button" className="button-secondary tpl-copy-code-btn" onClick={() => void copyGeneratedHtml()}>
                    {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                    {copiedCode ? 'Copié !' : 'Copier le HTML complet'}
                  </button>
                  <pre className="tpl-code-preview">{previewHtml}</pre>
                </div>
              ) : (
                <div className={`tpl-iframe-shell ${previewMode === 'mobile' ? 'is-mobile' : ''}`}>
                  <iframe title="Aperçu du modèle d’e-mail" sandbox="" srcDoc={previewHtml} />
                </div>
              )}

              <div className="tpl-preview-foot">
                <Check size={14} /> Aperçu instantané et isolé — aucun e-mail n’est envoyé.
              </div>
            </section>
          </aside>
        </form>

        {!readOnly && (
          <div className="tpl-bottom-bar">
            <button type="button" className="button-secondary" onClick={() => setView('library')}>Annuler</button>
            <button type="submit" form="template-editor-form" className="button-primary" disabled={saving || !storageAvailable}>
              {saving ? <LoaderCircle size={15} className="campaign-spin" /> : <Save size={15} />}
              {saving ? 'Enregistrement…' : 'Enregistrer le modèle'}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="workspace-stack tpl-library-page">
      <header className="page-hero">
        <div className="page-hero-copy">
          <span className="eyebrow text-teal">MODÈLES &amp; HTML SUR MESURE</span>
          <h1>Bibliothèque de modèles</h1>
          <p>Composez des e-mails professionnels avec blocs visuels ou code HTML libre, prévisualisez en direct et réutilisez dans vos campagnes.</p>
        </div>
        <div className="hero-actions">
          <Link href="/spam-checker" className="button-secondary">Score anti-spam</Link>
          <button type="button" className="button-secondary" onClick={() => startNew(true)}>
            <Code2 size={15} /> Nouveau en HTML libre
          </button>
          <button type="button" className="button-primary" onClick={() => startNew(false)}>
            <Plus size={16} /> Nouveau modèle
          </button>
        </div>
      </header>

      {!storageAvailable && (
        <div className="tpl-alert-warn">
          <FileText size={16} />
          <span>{storageMessage || 'Les modèles intégrés sont consultables. La sauvegarde nécessite la base Supabase.'}</span>
        </div>
      )}
      {loadError && (
        <div className="contact-form-error" role="alert">
          <X size={16} />
          <span>{loadError} Les modèles intégrés restent disponibles.</span>
          <button type="button" className="button-secondary" onClick={() => void loadTemplates()}>Réessayer</button>
        </div>
      )}

      <section className="toolbar-card">
        <div className="tpl-library-toolbar">
          <div className="search-input-wrap" style={{ flex: 1 }}>
            <Search size={17} aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un modèle par nom, catégorie ou objet…"
              aria-label="Rechercher un modèle"
            />
            {query && (
              <button type="button" className="search-clear-btn" onClick={() => setQuery('')} aria-label="Effacer">
                <X size={14} />
              </button>
            )}
          </div>
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Filtrer par catégorie">
            <option value="all">Toutes catégories</option>
            {categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <span className="tpl-count-pill">
            {filteredTemplates.length} modèle{filteredTemplates.length === 1 ? '' : 's'}
          </span>
        </div>
      </section>

      {loading && (
        <div className="tpl-loading card-surface">
          <LoaderCircle size={18} className="campaign-spin" /> Chargement de la bibliothèque…
        </div>
      )}

      {!loading && filteredTemplates.length > 0 && (
        <div className="tpl-card-grid">
          {filteredTemplates.map((template, index) => (
            <article className="tpl-card card-surface" key={template.id}>
              <div className={`tpl-card-art art-${index % 4}`}>
                <span className="tpl-art-brand">ASSURIALIS</span>
                <span className="tpl-art-cat">{template.category}</span>
                <strong>{template.name}</strong>
                <span className="tpl-art-meta">
                  {template.blocks.length} bloc{template.blocks.length > 1 ? 's' : ''}
                  {template.blocks.some((b) => b.type === 'html') ? ' · HTML libre' : ''}
                </span>
              </div>
              <div className="tpl-card-body">
                <div className="tpl-card-badges">
                  <span className="list-pill">{template.category}</span>
                  <span className={template.isBuiltin ? 'tpl-badge-builtin' : 'tpl-badge-custom'}>
                    {template.isBuiltin ? 'Assurialis' : 'Personnel'}
                  </span>
                </div>
                <h2>{template.name}</h2>
                <p>{template.description || 'Modèle personnalisé par votre équipe.'}</p>
                <div className="tpl-card-subject">
                  <small>Objet</small>
                  <span>{template.subject}</span>
                </div>
                <div className="tpl-card-actions">
                  <button type="button" className="button-secondary" onClick={() => openTemplate(template, 'preview')}>
                    <Eye size={14} /> Aperçu
                  </button>
                  {template.isBuiltin ? (
                    <button type="button" className="button-primary" onClick={() => openTemplate(template, 'duplicate')}>
                      <Copy size={14} /> Personnaliser
                    </button>
                  ) : (
                    <>
                      <button type="button" className="button-primary" onClick={() => openTemplate(template, 'edit')}>
                        <Pencil size={14} /> Modifier
                      </button>
                      <button
                        type="button"
                        className="row-action-delete"
                        onClick={() => void deleteTemplate(template)}
                        title="Supprimer"
                        aria-label={`Supprimer ${template.name}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && filteredTemplates.length === 0 && (
        <div className="empty-state card-surface">
          <div className="empty-icon"><FileText size={26} /></div>
          <h2>Aucun modèle correspondant</h2>
          <p>Effacez votre recherche ou créez un nouveau modèle visuel ou HTML libre.</p>
          <button type="button" className="button-secondary" onClick={() => { setQuery(''); setCategory('all'); }}>
            Effacer les filtres
          </button>
        </div>
      )}
    </div>
  );
}
