'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowUp, ArrowDown, Check, ChevronDown, Copy, Eye, FileText,
  LoaderCircle, Mail, Monitor, Pencil, Plus, Save, Search, Smartphone,
  Trash2, Type, X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BUILT_IN_TEMPLATES,
  PERSONALIZATION_FIELDS,
  SAMPLE_CONTACT,
  personalizePlainText,
  renderTemplatePreviewHtml,
  type EmailTemplate,
  type EmailTemplateBlock,
  type TemplateContact,
} from '@/lib/email/templates';

type TemplateDraft = Pick<EmailTemplate, 'name' | 'category' | 'description' | 'subject' | 'preheader' | 'blocks'>;
type WorkspaceView = 'library' | 'editor';
type PreviewMode = 'desktop' | 'mobile';

const newBlockId = () => globalThis.crypto?.randomUUID?.() ?? `block-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function emptyDraft(): TemplateDraft {
  return {
    name: 'Nouveau modèle',
    category: 'Général',
    description: '',
    subject: '',
    preheader: '',
    blocks: [
      { id: newBlockId(), type: 'heading', text: 'Bonjour {{prenom}},' },
      { id: newBlockId(), type: 'paragraph', text: 'Rédigez votre message ici.' },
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
  if (type === 'heading') return 'Titre';
  if (type === 'paragraph') return 'Texte';
  if (type === 'button') return 'Bouton';
  return 'Séparateur';
}

export function EmailTemplatesWorkspace() {
  const [templates, setTemplates] = useState<EmailTemplate[]>(BUILT_IN_TEMPLATES);
  const [view, setView] = useState<WorkspaceView>('library');
  const [draft, setDraft] = useState<TemplateDraft>(emptyDraft);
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

  async function loadTemplates() {
    setLoading(true);
    setLoadError('');
    try {
      const response = await fetch('/api/templates', { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Impossible de charger les modèles.');
      setTemplates(Array.isArray(data.templates) ? data.templates as EmailTemplate[] : BUILT_IN_TEMPLATES);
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

  useEffect(() => { void loadTemplates(); }, []);

  const categories = useMemo(() => Array.from(new Set(templates.map((template) => template.category))).sort((a, b) => a.localeCompare(b, 'fr')), [templates]);
  const filteredTemplates = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('fr');
    return templates.filter((template) => {
      const matchesCategory = category === 'all' || template.category === category;
      const matchesQuery = !needle || [template.name, template.category, template.description, template.subject]
        .some((value) => value.toLocaleLowerCase('fr').includes(needle));
      return matchesCategory && matchesQuery;
    });
  }, [templates, query, category]);

  function startNew() {
    setDraft(emptyDraft());
    setEditingId(null);
    setReadOnly(false);
    setSaveError('');
    setView('editor');
  }

  function openTemplate(template: EmailTemplate, mode: 'preview' | 'edit' | 'duplicate') {
    setDraft(toDraft(template));
    setSaveError('');
    if (mode === 'preview') {
      setEditingId(null);
      setReadOnly(true);
    } else if (mode === 'edit' && !template.isBuiltin) {
      setEditingId(template.id);
      setReadOnly(false);
    } else {
      setEditingId(null);
      setReadOnly(false);
      setDraft((current) => ({ ...current, name: `Copie de ${template.name}` }));
    }
    setView('editor');
  }

  function updateDraft<K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function updateBlock(index: number, patch: Partial<EmailTemplateBlock>) {
    setDraft((current) => ({
      ...current,
      blocks: current.blocks.map((block, blockIndex) => blockIndex === index
        ? { ...block, ...patch } as EmailTemplateBlock
        : block),
    }));
  }

  function moveBlock(index: number, direction: -1 | 1) {
    setDraft((current) => {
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
          : { id: newBlockId(), type };
    setDraft((current) => ({ ...current, blocks: [...current.blocks, block] }));
  }

  function removeBlock(index: number) {
    setDraft((current) => ({ ...current, blocks: current.blocks.filter((_, blockIndex) => blockIndex !== index) }));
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

  function updateSampleContact(key: keyof TemplateContact, value: string) {
    setSampleContact((current) => ({ ...current, [key]: value }));
  }

  if (view === 'editor') {
    return (
      <div className="page-wrap templates-page template-editor-page">
        <div className="template-editor-topbar">
          <button type="button" className="button-secondary button-small" onClick={() => setView('library')}><ArrowLeft size={15} /> Bibliothèque</button>
          <div className="template-editor-title"><span className="eyebrow text-teal">PHASE 3 · ÉDITEUR DE MODÈLE</span><h1>{readOnly ? 'Aperçu du modèle' : editingId ? 'Modifier le modèle' : 'Créer un modèle'}</h1></div>
          <div className="template-editor-top-actions">
            {readOnly ? <button type="button" className="button-primary button-small" onClick={() => openTemplate({ ...draft, id: 'preview-copy', isBuiltin: true }, 'duplicate')}><Copy size={14} /> Dupliquer pour modifier</button> : <button type="submit" form="template-editor-form" className="button-primary button-small" disabled={saving || !storageAvailable}><Save size={14} /> {saving ? 'Enregistrement…' : 'Enregistrer'}</button>}
          </div>
        </div>

        {!storageAvailable && <div className="template-storage-alert"><FileText size={16} /><span>{storageMessage || 'La base Supabase n’est pas configurée ou la migration Phase 3 n’est pas encore appliquée. Les modèles intégrés restent consultables, mais l’enregistrement est désactivé.'}</span></div>}
        {saveError && <div className="template-error-banner"><X size={15} /><span>{saveError}</span></div>}

        <form id="template-editor-form" onSubmit={saveTemplate} className="template-editor-grid">
          <div className="template-editor-controls">
            <section className="template-editor-section card-surface">
              <div className="template-section-heading"><div><span className="eyebrow text-teal">CONTENU</span><h2>Informations du modèle</h2></div><Mail size={18} /></div>
              <div className="template-metadata-grid">
                <div className="form-field"><label htmlFor="template-name">Nom du modèle</label><input id="template-name" required maxLength={120} disabled={readOnly} value={draft.name} onChange={(event) => updateDraft('name', event.target.value)} /></div>
                <div className="form-field"><label htmlFor="template-category">Catégorie</label><input id="template-category" required maxLength={60} disabled={readOnly} value={draft.category} onChange={(event) => updateDraft('category', event.target.value)} /></div>
                <div className="form-field template-field-wide"><label htmlFor="template-description">Description interne</label><input id="template-description" maxLength={280} disabled={readOnly} value={draft.description} placeholder="À quoi sert ce modèle ?" onChange={(event) => updateDraft('description', event.target.value)} /></div>
                <div className="form-field template-field-wide"><label htmlFor="template-subject">Objet de l’e-mail</label><input id="template-subject" required maxLength={255} disabled={readOnly} value={draft.subject} placeholder="Ex. Un foyer serein, ça se prépare" onChange={(event) => updateDraft('subject', event.target.value)} /></div>
                <div className="form-field template-field-wide"><label htmlFor="template-preheader">Pré-en-tête <small>· aperçu après l’objet</small></label><input id="template-preheader" maxLength={255} disabled={readOnly} value={draft.preheader} placeholder="Une courte phrase complémentaire" onChange={(event) => updateDraft('preheader', event.target.value)} /></div>
              </div>
            </section>

            <section className="template-editor-section card-surface">
              <div className="template-section-heading"><div><span className="eyebrow text-teal">BLOCS</span><h2>Corps du message</h2><p>Les variables sont remplacées uniquement dans l’aperçu.</p></div><Type size={18} /></div>
              <div className="template-block-list">
                {draft.blocks.map((block, index) => (
                  <article className="template-block-card" key={block.id}>
                    <div className="template-block-header">
                      <span className="template-block-index">{String(index + 1).padStart(2, '0')}</span>
                      <strong>{blockLabel(block.type)}</strong>
                      {!readOnly && <div className="template-block-actions">
                        <button type="button" title="Monter" aria-label="Monter le bloc" disabled={index === 0} onClick={() => moveBlock(index, -1)}><ArrowUp size={14} /></button>
                        <button type="button" title="Descendre" aria-label="Descendre le bloc" disabled={index === draft.blocks.length - 1} onClick={() => moveBlock(index, 1)}><ArrowDown size={14} /></button>
                        <button type="button" title="Supprimer" aria-label="Supprimer le bloc" onClick={() => removeBlock(index)}><Trash2 size={14} /></button>
                      </div>}
                    </div>
                    {block.type === 'heading' && <div className="form-field"><label htmlFor={`block-${block.id}`}>Titre <small>· variables disponibles : {'{{prenom}}'}, {'{{nom}}'}, {'{{email}}'}</small></label><textarea id={`block-${block.id}`} rows={2} maxLength={600} disabled={readOnly} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /></div>}
                    {block.type === 'paragraph' && <div className="form-field"><label htmlFor={`block-${block.id}`}>Texte <small>· vous pouvez créer des paragraphes avec des retours à la ligne</small></label><textarea id={`block-${block.id}`} rows={4} maxLength={3000} disabled={readOnly} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /></div>}
                    {block.type === 'button' && <div className="template-button-fields">
                      <div className="form-field"><label htmlFor={`block-label-${block.id}`}>Libellé</label><input id={`block-label-${block.id}`} required maxLength={120} disabled={readOnly} value={block.text} onChange={(event) => updateBlock(index, { text: event.target.value })} /></div>
                      <div className="form-field"><label htmlFor={`block-url-${block.id}`}>Lien HTTPS <small>· facultatif en phase de conception</small></label><input id={`block-url-${block.id}`} type="url" maxLength={2048} disabled={readOnly} value={block.url} placeholder="https://…" onChange={(event) => updateBlock(index, { url: event.target.value })} /></div>
                    </div>}
                    {block.type === 'divider' && <p className="template-divider-hint">Une ligne discrète sépare les sections dans l’e-mail.</p>}
                  </article>
                ))}
              </div>
              {!readOnly && <div className="template-add-blocks">
                <span>Ajouter un bloc</span>
                <button type="button" onClick={() => addBlock('heading')}><Plus size={13} /> Titre</button>
                <button type="button" onClick={() => addBlock('paragraph')}><Plus size={13} /> Texte</button>
                <button type="button" onClick={() => addBlock('button')}><Plus size={13} /> Bouton</button>
                <button type="button" onClick={() => addBlock('divider')}><Plus size={13} /> Séparateur</button>
              </div>}
              <div className="template-variable-note"><strong>Personnalisation prise en charge</strong><span>{PERSONALIZATION_FIELDS.map((field) => <code key={field.key}>{`{{${field.key}}}`}</code>)} · utilisez uniquement les données déjà présentes sur la fiche contact.</span></div>
            </section>
          </div>

          <aside className="template-preview-column">
            <section className="template-preview-panel card-surface">
              <div className="template-section-heading"><div><span className="eyebrow text-teal">APERÇU EN DIRECT</span><h2>Rendu du message</h2></div><Eye size={18} /></div>
              <div className="template-preview-inbox"><span><Mail size={12} /> Objet</span><strong>{personalizePlainText(draft.subject || 'Objet de votre e-mail', sampleContact)}</strong><small>{personalizePlainText(draft.preheader || 'Pré-en-tête', sampleContact)}</small></div>
              <div className="template-preview-controls">
                <span>Données fictives</span>
                <div><button type="button" className={previewMode === 'desktop' ? 'preview-mode-active' : ''} onClick={() => setPreviewMode('desktop')} aria-label="Aperçu ordinateur"><Monitor size={15} /></button><button type="button" className={previewMode === 'mobile' ? 'preview-mode-active' : ''} onClick={() => setPreviewMode('mobile')} aria-label="Aperçu mobile"><Smartphone size={15} /></button></div>
              </div>
              <div className="template-sample-fields">
                {PERSONALIZATION_FIELDS.map((field) => <label key={field.key}><span>{field.label}</span><input value={sampleContact[field.key]} onChange={(event) => updateSampleContact(field.key, event.target.value)} aria-label={`Aperçu : ${field.label}`} /></label>)}
              </div>
              <div className={`template-iframe-wrap ${previewMode === 'mobile' ? 'template-iframe-mobile' : ''}`}>
                <iframe title="Aperçu du modèle d’e-mail" sandbox="" srcDoc={renderTemplatePreviewHtml(draft, sampleContact)} />
              </div>
              <div className="template-preview-footnote"><Check size={13} /> Aperçu local avec des données fictives. Aucun e-mail n’est envoyé.</div>
            </section>
          </aside>
        </form>
        {!readOnly && <div className="template-editor-bottom-actions"><button type="button" className="button-secondary" onClick={() => setView('library')}>Annuler</button><button type="submit" form="template-editor-form" className="button-primary" disabled={saving || !storageAvailable}><Save size={15} /> {saving ? <><LoaderCircle size={14} className="template-spin" /> Enregistrement…</> : 'Enregistrer le modèle'}</button></div>}
      </div>
    );
  }

  return (
    <div className="page-wrap templates-page">
      <div className="page-heading template-page-heading">
        <div><div className="eyebrow text-teal"><span className="eyebrow-dot" /> PHASE 3 · MODÈLES & CONTENU</div><h1>Une bibliothèque à votre image.</h1><p>Composez des e-mails clairs, personnalisez-les et vérifiez le rendu avant toute utilisation.</p></div>
        <div className="heading-actions"><Link href="/spam-checker" className="button-secondary">Score anti-spam</Link><button type="button" className="button-primary" onClick={startNew}><Plus size={16} /> Nouveau modèle</button></div>
      </div>

      {!storageAvailable && <div className="template-storage-alert"><FileText size={16} /><span>{storageMessage || 'Les modèles intégrés sont consultables. L’enregistrement nécessite une base configurée et la migration Phase 3 appliquée.'}</span></div>}
      {loadError && <div className="template-error-banner"><X size={15} /><span>{loadError} Les modèles intégrés restent disponibles en lecture seule.</span><button type="button" onClick={() => void loadTemplates()}>Réessayer</button></div>}

      <div className="template-library-note"><div className="template-library-note-icon"><Check size={16} /></div><div><strong>Contenu préparatoire uniquement</strong><span>Les modèles ne sont ni des campagnes ni des envois. Vérifiez toute information produit, garantie et mention réglementaire auprès de vos équipes.</span></div></div>

      <div className="template-library-toolbar">
        <label className="template-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher un modèle…" aria-label="Rechercher un modèle" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Effacer la recherche"><X size={13} /></button>}</label>
        <label className="template-category-select"><span>Catégorie</span><select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">Toutes</option>{categories.map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown size={13} /></label>
        <span className="template-result-count">{filteredTemplates.length} modèle{filteredTemplates.length === 1 ? '' : 's'}</span>
      </div>

      {loading && <div className="template-loading"><LoaderCircle size={18} className="template-spin" /> Chargement de la bibliothèque…</div>}
      {!loading && filteredTemplates.length > 0 && <div className="template-card-grid">
        {filteredTemplates.map((template, index) => (
          <article className="template-card card-surface" key={template.id}>
            <div className={`template-card-art template-art-${index % 4}`}>
              <span className="template-art-brand">ASSURIALIS <small>· L’assurance en toute confiance</small></span>
              <span className="template-art-kicker">{template.category}</span>
              <strong>{template.name}</strong>
              <span className="template-art-line" /><span className="template-art-line short" />
              <span className="template-art-button">APERÇU</span>
              <span className="template-art-caption">{template.blocks.length} blocs · personnalisation</span>
            </div>
            <div className="template-card-body">
              <div className="template-card-labels"><span className="template-category-chip">{template.category}</span><span className={template.isBuiltin ? 'template-owner-chip' : 'template-owner-chip template-owner-custom'}>{template.isBuiltin ? 'Assurialis' : 'Personnel'}</span></div>
              <h2>{template.name}</h2>
              <p>{template.description || 'Modèle personnalisé par votre équipe.'}</p>
              <div className="template-card-subject"><small>Objet</small><span>{template.subject}</span></div>
              <div className="template-card-actions">
                <button type="button" className="button-secondary button-small" onClick={() => openTemplate(template, 'preview')}><Eye size={13} /> Aperçu</button>
                {template.isBuiltin
                  ? <button type="button" className="button-primary button-small" onClick={() => openTemplate(template, 'duplicate')}><Copy size={13} /> Dupliquer</button>
                  : <><button type="button" className="button-primary button-small" onClick={() => openTemplate(template, 'edit')}><Pencil size={13} /> Modifier</button><button type="button" className="template-delete-button" onClick={() => void deleteTemplate(template)} title="Supprimer le modèle" aria-label={`Supprimer ${template.name}`}><Trash2 size={14} /></button></>}
              </div>
            </div>
          </article>
        ))}
      </div>}
      {!loading && !filteredTemplates.length && <div className="template-empty card-surface"><FileText size={24} /><h2>Aucun modèle correspondant</h2><p>Essayez une autre recherche ou créez un nouveau modèle.</p><button type="button" className="button-secondary button-small" onClick={() => { setQuery(''); setCategory('all'); }}>Effacer les filtres</button></div>}
    </div>
  );
}
