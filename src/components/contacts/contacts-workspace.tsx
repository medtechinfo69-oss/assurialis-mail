'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowDownToLine, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, ContactRound, FileUp, Filter, ListFilter, MoreHorizontal,
  Plus, Search, ShieldAlert, Sparkles, Tag, Trash2, UsersRound, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDate, initials } from '@/lib/utils';
import { ContactDialog } from '@/components/contacts/contact-dialog';
import { ListDialog } from '@/components/contacts/list-dialog';
import type { ContactListView, ContactTagView, ContactView, ContactStatusValue } from '@/types/contact';

type Segment = { id: string; name: string; filters: { q?: string; status?: string; tag?: string; listId?: string } };
type Pagination = { page: number; pageSize: number; total: number; pages: number };
const statusLabel: Record<ContactStatusValue, string> = { ACTIVE: 'Actif', UNSUBSCRIBED: 'Désabonné', BOUNCED: 'En rebond', COMPLAINED: 'Plainte' };

export function ContactsWorkspace({ openNew = false }: { openNew?: boolean }) {
  const [contacts, setContacts] = useState<ContactView[]>([]);
  const [tags, setTags] = useState<ContactTagView[]>([]);
  const [lists, setLists] = useState<ContactListView[]>([]);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, pageSize: 20, total: 0, pages: 1 });
  const [q, setQ] = useState('');
  const [queryDraft, setQueryDraft] = useState('');
  const [status, setStatus] = useState('ALL');
  const [tag, setTag] = useState('');
  const [listId, setListId] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(openNew);
  const [listDialogOpen, setListDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ContactView | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkTag, setBulkTag] = useState('');
  const [savingSegment, setSavingSegment] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [segmentName, setSegmentName] = useState('');
  const [segmentsOpen, setSegmentsOpen] = useState(false);

  const loadOptions = useCallback(async () => {
    const [tagResponse, listResponse, segmentResponse] = await Promise.all([
      fetch('/api/contacts/tags'), fetch('/api/contact-lists'), fetch('/api/contact-segments'),
    ]);
    if (tagResponse.ok) setTags((await tagResponse.json()).tags);
    if (listResponse.ok) setLists((await listResponse.json()).lists);
    if (segmentResponse.ok) setSegments((await segmentResponse.json()).segments);
  }, []);

  const loadContacts = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError('');
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (q) params.set('q', q);
    if (status !== 'ALL') params.set('status', status);
    if (tag) params.set('tag', tag);
    if (listId) params.set('listId', listId);
    try {
      const response = await fetch(`/api/contacts?${params}`, { signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'Impossible de charger vos contacts.');
      setContacts(data.contacts); setPagination(data.pagination);
      setSelected([]);
    } catch (loadError) {
      if (loadError instanceof DOMException && loadError.name === 'AbortError') return;
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger vos contacts.');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [page, q, status, tag, listId]);

  useEffect(() => { void loadOptions(); }, [loadOptions]);
  useEffect(() => { const controller = new AbortController(); void loadContacts(controller.signal); return () => controller.abort(); }, [loadContacts]);
  useEffect(() => { if (openNew) { setEditing(null); setDialogOpen(true); } }, [openNew]);

  const selectedAll = contacts.length > 0 && contacts.every((contact) => selected.includes(contact.id));
  const currentFilters = useMemo(() => ({ q, status, tag, listId }), [q, status, tag, listId]);

  function beginCreate() { setEditing(null); setDialogOpen(true); }
  function beginEdit(contact: ContactView) { setEditing(contact); setDialogOpen(true); }
  function toggleSelected(id: string) { setSelected((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]); }
  function toggleAll() { setSelected(selectedAll ? [] : contacts.map((contact) => contact.id)); }
  function applySearch() { setQ(queryDraft.trim()); setPage(1); }

  async function runBulk(action: string, extra: Record<string, string> = {}) {
    if (!selected.length) return;
    if (action === 'delete' && !window.confirm(`Supprimer définitivement ${selected.length} contact(s) ?`)) return;
    const response = await fetch('/api/contacts/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ids: selected, ...extra }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { toast.error(data.error ?? 'Action impossible.'); return; }
    toast.success(`${data.affected} contact(s) mis à jour`);
    setSelected([]); await loadContacts(); await loadOptions();
  }

  async function deleteContact(contact: ContactView) {
    if (!window.confirm(`Supprimer ${contact.email} de votre base ?`)) return;
    const response = await fetch(`/api/contacts/${contact.id}`, { method: 'DELETE' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { toast.error(data.error ?? 'Suppression impossible.'); return; }
    toast.success('Contact supprimé'); await loadContacts(); await loadOptions();
  }

  function downloadExport(format: 'csv' | 'xlsx') {
    const params = new URLSearchParams({ format });
    if (q) params.set('q', q);
    if (status !== 'ALL') params.set('status', status);
    if (tag) params.set('tag', tag);
    if (listId) params.set('listId', listId);
    window.location.href = `/api/contacts/export?${params}`;
    setExportOpen(false);
  }

  async function saveSegment(event: React.FormEvent) {
    event.preventDefault();
    const response = await fetch('/api/contact-segments', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: segmentName, filters: currentFilters }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { toast.error(data.error ?? 'Impossible d’enregistrer ce segment.'); return; }
    toast.success('Segment enregistré'); setSavingSegment(false); setSegmentName(''); await loadOptions();
  }

  function applySegment(segment: Segment) {
    setQ(segment.filters.q ?? ''); setQueryDraft(segment.filters.q ?? ''); setStatus(segment.filters.status ?? 'ALL'); setTag(segment.filters.tag ?? ''); setListId(segment.filters.listId ?? ''); setPage(1); setSegmentsOpen(false);
  }

  async function removeSegment(segment: Segment) {
    if (!window.confirm(`Supprimer le segment « ${segment.name} » ?`)) return;
    const response = await fetch(`/api/contact-segments/${segment.id}`, { method: 'DELETE' });
    if (response.ok) { toast.success('Segment supprimé'); await loadOptions(); }
  }

  return <div className="page-wrap animate-fade-in">
    <div className="page-heading contacts-heading">
      <div><div className="eyebrow text-teal"><span className="eyebrow-dot" /> BASE DE DONNÉES</div><h1>Contacts</h1><p>Une base saine, segmentée et respectueuse de vos clients.</p></div>
      <div className="heading-actions"><div className="export-menu-wrap"><button className="button-secondary" onClick={() => setExportOpen((open) => !open)}><ArrowDownToLine size={16} /> Exporter <ChevronDown size={13} /></button>{exportOpen && <div className="dropdown-menu export-dropdown"><button onClick={() => downloadExport('csv')}><span className="export-format-icon">CSV</span><span><strong>Fichier CSV</strong><small>Format compatible avec tableurs</small></span></button><button onClick={() => downloadExport('xlsx')}><span className="export-format-icon export-xlsx">XLS</span><span><strong>Classeur Excel</strong><small>Format .xlsx</small></span></button></div>}</div><Link className="button-secondary" href="/contacts/import"><FileUp size={16} /> Importer</Link><button className="button-primary" onClick={beginCreate}><Plus size={17} /> Ajouter un contact</button></div>
    </div>

    <div className="contacts-summary-row">
      <div className="contacts-summary-card"><span className="summary-icon summary-navy"><UsersRound size={17} /></span><span><strong>{loading ? '—' : pagination.total.toLocaleString('fr-FR')}</strong><small>{q || status !== 'ALL' || tag || listId ? 'résultats filtrés' : 'contacts au total'}</small></span></div>
      <div className="contacts-summary-card"><span className="summary-icon summary-teal"><Tag size={17} /></span><span><strong>{tags.length}</strong><small>tags actifs</small></span></div>
      <div className="contacts-summary-card"><span className="summary-icon summary-violet"><ListFilter size={17} /></span><span><strong>{lists.length}</strong><small>listes</small></span></div>
      <button className="manage-lists-button" onClick={() => setListDialogOpen(true)}><Plus size={15} /> Créer une liste</button>
    </div>

    <section className="contacts-card card-surface">
      <div className="contacts-toolbar">
        <div className="search-field"><Search size={17} /><input value={queryDraft} onChange={(event) => setQueryDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') applySearch(); }} placeholder="Rechercher un nom ou une adresse…" aria-label="Rechercher des contacts" /><button onClick={applySearch} aria-label="Lancer la recherche"><ArrowRight size={16} /></button></div>
        <div className="filter-controls">
          <div className="select-with-icon"><Filter size={15} /><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filtrer par statut"><option value="ALL">Tous les statuts</option><option value="ACTIVE">Actifs</option><option value="UNSUBSCRIBED">Désabonnés</option><option value="BOUNCED">En rebond</option><option value="COMPLAINED">Plaintes</option></select></div>
          <div className="select-with-icon"><Tag size={15} /><select value={tag} onChange={(event) => { setTag(event.target.value); setPage(1); }} aria-label="Filtrer par tag"><option value="">Tous les tags</option>{tags.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}</select></div>
          <div className="select-with-icon"><ContactRound size={15} /><select value={listId} onChange={(event) => { setListId(event.target.value); setPage(1); }} aria-label="Filtrer par liste"><option value="">Toutes les listes</option>{lists.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
          <div className="segment-menu-wrap"><button className={`button-filter ${segmentsOpen ? 'filter-open' : ''}`} onClick={() => { setSegmentsOpen((open) => !open); }}><Sparkles size={15} /> Segments <ChevronDown size={14} /></button>{segmentsOpen && <div className="dropdown-menu segment-dropdown"><div className="dropdown-title">Segments enregistrés</div>{segments.length ? segments.map((segment) => <div className="segment-row" key={segment.id}><button onClick={() => applySegment(segment)}><span className="segment-dot" />{segment.name}</button><button className="segment-delete" onClick={() => removeSegment(segment)} aria-label={`Supprimer ${segment.name}`}><X size={13} /></button></div>) : <p className="dropdown-empty">Enregistrez une recherche pour la retrouver ici.</p>}<button className="dropdown-create" onClick={() => { setSavingSegment(true); setSegmentsOpen(false); }}><Plus size={14} /> Enregistrer la vue actuelle</button></div>}</div>
        </div>
      </div>
      {savingSegment && <form className="save-segment-form" onSubmit={saveSegment}><div><Sparkles size={16} /><span>Enregistrer cette vue</span></div><input autoFocus placeholder="Nom du segment" value={segmentName} onChange={(event) => setSegmentName(event.target.value)} required maxLength={120} /><button className="button-primary button-small" type="submit">Enregistrer</button><button className="icon-ghost" type="button" onClick={() => setSavingSegment(false)} aria-label="Annuler"><X size={16} /></button><small>Les filtres d’engagement seront disponibles après l’activation des campagnes.</small></form>}
      {selected.length > 0 && <div className="bulk-toolbar"><div className="bulk-selected"><span className="bulk-check"><Check size={13} /></span><strong>{selected.length} sélectionné(s)</strong></div><div className="bulk-actions"><button onClick={() => runBulk('status', { status: 'UNSUBSCRIBED' })}>Désabonner</button><button onClick={() => runBulk('status', { status: 'ACTIVE' })}>Réactiver</button><div className="bulk-tag-input"><input placeholder="Ajouter un tag…" value={bulkTag} onChange={(event) => setBulkTag(event.target.value)} /><button disabled={!bulkTag.trim()} onClick={() => runBulk('addTag', { tagName: bulkTag.trim() })}><Tag size={14} /> Appliquer</button></div><button className="bulk-danger" onClick={() => runBulk('delete')}><Trash2 size={15} /> Supprimer</button><button className="bulk-close" onClick={() => setSelected([])} aria-label="Vider la sélection"><X size={16} /></button></div></div>}

      {error ? <div className="contacts-error"><AlertTriangle size={18} /><div><strong>Impossible de charger les contacts</strong><span>{error}</span></div><button className="button-secondary" onClick={() => void loadContacts()}>Réessayer</button></div> : loading && contacts.length === 0 ? <div className="table-skeleton"><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line" /><div className="skeleton skeleton-line" /></div> : contacts.length === 0 ? <div className="contacts-empty"><div className="empty-art"><div className="empty-orbit orbit-a" /><div className="empty-orbit orbit-b" /><span><ContactRound size={27} /></span></div><h3>{pagination.total === 0 ? 'Votre base commence ici.' : 'Aucun résultat pour ces filtres.'}</h3><p>{pagination.total === 0 ? 'Importez un fichier CSV ou Excel, ou ajoutez votre premier contact en quelques secondes.' : 'Essayez un autre filtre ou une recherche différente.'}</p><div className="empty-actions">{pagination.total === 0 && <Link className="button-primary" href="/contacts/import"><FileUp size={16} /> Importer des contacts</Link>}{pagination.total === 0 ? <button className="button-secondary" onClick={beginCreate}>Ajouter un contact</button> : <button className="button-secondary" onClick={() => { setQ(''); setQueryDraft(''); setStatus('ALL'); setTag(''); setListId(''); setPage(1); }}>Effacer les filtres</button>}</div>{pagination.total === 0 && <button className="empty-add-link" onClick={beginCreate}>ou ajouter manuellement <ArrowRight size={14} /></button>}</div> : <>
        <div className="contacts-table-scroll"><table className="contacts-table"><thead><tr><th className="check-column"><input type="checkbox" checked={selectedAll} onChange={toggleAll} aria-label="Tout sélectionner" /></th><th>CONTACT</th><th>STATUT</th><th>TAGS</th><th>CONSENTEMENT</th><th>ENGAGEMENT</th><th aria-label="Actions" /></tr></thead><tbody>{contacts.map((contact) => <tr key={contact.id} className={selected.includes(contact.id) ? 'row-selected' : ''}>
          <td className="check-column"><input type="checkbox" checked={selected.includes(contact.id)} onChange={() => toggleSelected(contact.id)} aria-label={`Sélectionner ${contact.email}`} /></td>
          <td><button className="contact-cell" onClick={() => beginEdit(contact)}><span className="contact-avatar">{initials(contact.prenom, contact.nom)}</span><span className="contact-identity"><strong>{contact.prenom || contact.nom ? `${contact.prenom} ${contact.nom}`.trim() : 'Sans nom'}{contact.isRoleAddress && <span className="role-flag" title="Adresse de rôle à vérifier"><ShieldAlert size={13} /></span>}</strong><small>{contact.email}</small></span></button></td>
          <td><span className={`status-pill status-${contact.status.toLowerCase()}`}><span />{statusLabel[contact.status]}</span></td>
          <td><div className="contact-tags">{contact.tags.slice(0, 2).map((item) => <span key={item.id} className="tag-chip" style={{ '--tag-color': item.color } as React.CSSProperties}>{item.name}</span>)}{contact.tags.length > 2 && <span className="tag-extra">+{contact.tags.length - 2}</span>}{contact.tags.length === 0 && <span className="empty-cell">—</span>}</div></td>
          <td><span className="consent-date">{formatDate(contact.consentAt)}</span><small className="consent-source">{contact.consentSource || 'Source non renseignée'}</small></td>
          <td><div className="engagement-cell"><span className="engagement-score">{contact.engagementScore}</span><div className="engagement-track"><span style={{ width: `${Math.min(100, contact.engagementScore)}%` }} /></div></div></td>
          <td><div className="row-actions"><button className="row-action" onClick={() => beginEdit(contact)} aria-label={`Modifier ${contact.email}`} title="Modifier"><MoreHorizontal size={17} /></button><button className="row-action row-delete" onClick={() => void deleteContact(contact)} aria-label={`Supprimer ${contact.email}`} title="Supprimer"><Trash2 size={15} /></button></div></td>
        </tr>)}</tbody></table></div>
        <div className="table-footer"><div>Affichage de <strong>{Math.min((page - 1) * pagination.pageSize + 1, pagination.total)}–{Math.min(page * pagination.pageSize, pagination.total)}</strong> sur <strong>{pagination.total.toLocaleString('fr-FR')}</strong> contacts</div><div className="pagination-controls"><button disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} aria-label="Page précédente"><ChevronLeft size={17} /></button><span>Page <strong>{page}</strong> sur {pagination.pages}</span><button disabled={page >= pagination.pages} onClick={() => setPage((value) => Math.min(pagination.pages, value + 1))} aria-label="Page suivante"><ChevronRight size={17} /></button></div></div>
      </>}
    </section>
    <div className="contacts-bottom-note"><CircleHelp size={15} /><span>Le suivi des ouvertures et des clics apparaîtra ici lorsque les campagnes seront activées.</span><Link href="/campaigns">Voir la feuille de route <ArrowRight size={13} /></Link></div>
    {dialogOpen && <ContactDialog contact={editing} lists={lists} onClose={() => { setDialogOpen(false); setEditing(null); }} onSaved={() => { void loadContacts(); void loadOptions(); }} />}
    {listDialogOpen && <ListDialog onClose={() => setListDialogOpen(false)} onCreated={() => { void loadOptions(); }} />}
  </div>;
}
