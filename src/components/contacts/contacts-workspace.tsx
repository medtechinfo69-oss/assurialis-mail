'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  Pencil,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { ContactDialog } from '@/components/contacts/contact-dialog';
import { ListDialog } from '@/components/contacts/list-dialog';
import { useLive } from '@/components/live/live-provider';
import type { ContactListView, ContactView } from '@/types/contact';

function contactDisplayName(contact: ContactView) {
  const full = [contact.prenom, contact.nom].filter(Boolean).join(' ').trim();
  return full || contact.email.split('@')[0] || contact.email;
}

function statusLabel(status: ContactView['status']) {
  if (status === 'ACTIVE') return 'Actif';
  if (status === 'UNSUBSCRIBED') return 'Désabonné';
  if (status === 'BOUNCED') return 'En rebond';
  return 'Plainte';
}

function contactInitials(contact: ContactView) {
  const full = contactDisplayName(contact);
  return full
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'C';
}

type Stats = { total: number; active: number; unsubscribed: number; bounced: number; complained: number; flagged: number };
type SegmentView = { id: string; name: string; filters: { status?: string; tag?: string; listId?: string; q?: string; role?: boolean } };

const emptyStats: Stats = { total: 0, active: 0, unsubscribed: 0, bounced: 0, complained: 0, flagged: 0 };

export function ContactsWorkspace({ openNew = false }: { openNew?: boolean } = {}) {
  const [contacts, setContacts] = useState<ContactView[]>([]);
  const [lists, setLists] = useState<ContactListView[]>([]);
  const [segments, setSegments] = useState<SegmentView[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [stats, setStats] = useState<Stats>(emptyStats);
  const [selected, setSelected] = useState<string[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [tag, setTag] = useState('');
  const [listId, setListId] = useState('');
  const [roleOnly, setRoleOnly] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(openNew);
  const [editing, setEditing] = useState<ContactView | null>(null);
  const [listDialogOpen, setListDialogOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const { live } = useLive();
  const prevLiveSigRef = useRef<string | null>(null);

  // Instant debounced live search (220ms) — avoids unnecessary requests while typing
  useEffect(() => {
    if (queryInput.trim() === query) return;
    const timer = window.setTimeout(() => {
      setQuery(queryInput.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, queryInput]);

  const params = useMemo(() => {
    const search = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (query) search.set('q', query);
    if (status) search.set('status', status);
    if (tag) search.set('tag', tag);
    if (listId) search.set('listId', listId);
    if (roleOnly) search.set('role', 'true');
    return search;
  }, [listId, page, pageSize, query, roleOnly, status, tag]);

  const applyMeta = useCallback((meta?: { stats?: Stats; lists?: ContactListView[]; segments?: SegmentView[]; allTags?: string[] }) => {
    if (!meta) return;
    if (meta.stats) setStats(meta.stats);
    if (meta.lists) setLists(meta.lists);
    if (meta.segments) setSegments(meta.segments);
    if (meta.allTags) setAllTags(meta.allTags);
  }, []);

  const loadContacts = useCallback(async (withMeta = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    if (hasLoadedOnceRef.current) setRefreshing(true);
    else setInitialLoading(true);
    try {
      const url = new URLSearchParams(params);
      if (withMeta || !hasLoadedOnceRef.current) url.set('includeMeta', '1');
      const response = await fetch(`/api/contacts?${url.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        toast.error('Impossible de charger les contacts.');
        return;
      }
      const data = await response.json();
      setContacts(data.contacts ?? []);
      setPages(data.pagination?.pages ?? 1);
      setTotal(data.pagination?.total ?? 0);
      applyMeta(data.meta);
      setSelected([]);
      hasLoadedOnceRef.current = true;
    } catch (error) {
      if ((error as { name?: string }).name !== 'AbortError') {
        toast.error('Erreur réseau lors du chargement des contacts.');
      }
    } finally {
      if (abortRef.current === controller) {
        setInitialLoading(false);
        setRefreshing(false);
      }
    }
  }, [applyMeta, params]);

  useEffect(() => {
    loadContacts(!hasLoadedOnceRef.current).catch(() => {});
  }, [loadContacts]);

  const liveSig = live
    ? `${live.contacts.total}|${live.contacts.active}|${live.contacts.unsubscribed}|${live.contacts.bounced}|${live.contacts.complained}|${live.contacts.hotLeads}`
    : '';
  useEffect(() => {
    if (!liveSig || !hasLoadedOnceRef.current) return;
    if (prevLiveSigRef.current === null) {
      prevLiveSigRef.current = liveSig;
      return;
    }
    if (prevLiveSigRef.current !== liveSig) {
      prevLiveSigRef.current = liveSig;
      void loadContacts(true);
    }
  }, [liveSig, loadContacts]);

  const availableTags = useMemo(() => {
    if (allTags.length > 0) return allTags;
    return Array.from(new Set(contacts.flatMap((c) => c.tags.map((item) => item.name)))).sort();
  }, [allTags, contacts]);

  const allChecked = contacts.length > 0 && selected.length === contacts.length;
  const activeFilters = Boolean(query || status || tag || listId || roleOnly);
  const startIndex = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIndex = Math.min(total, page * pageSize);

  function resetFilters() {
    setQueryInput('');
    setQuery('');
    setStatus('');
    setTag('');
    setListId('');
    setRoleOnly(false);
    setPage(1);
  }

  function applySegment(segment: SegmentView) {
    const q = segment.filters.q ?? '';
    setQueryInput(q);
    setQuery(q);
    setStatus(segment.filters.status && segment.filters.status !== 'ALL' ? segment.filters.status : '');
    setTag(segment.filters.tag ?? '');
    setListId(segment.filters.listId ?? '');
    setRoleOnly(Boolean(segment.filters.role));
    setPage(1);
  }

  async function saveSegment() {
    const name = window.prompt('Nom du segment à enregistrer :');
    if (!name?.trim()) return;
    const response = await fetch('/api/contact-segments', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        filters: {
          q: query || undefined,
          status: status || undefined,
          tag: tag || undefined,
          listId: listId || undefined,
          role: roleOnly || undefined,
        },
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { toast.error(data.error ?? 'Impossible d’enregistrer le segment.'); return; }
    toast.success('Segment enregistré');
    loadContacts(true);
  }

  async function deleteContact(contact: ContactView) {
    if (!window.confirm(`Supprimer définitivement ${contact.email} ?`)) return;
    // Optimistic UI removal for instant feedback
    const prev = contacts;
    setContacts((curr) => curr.filter((c) => c.id !== contact.id));
    setTotal((t) => Math.max(0, t - 1));
    const response = await fetch(`/api/contacts/${contact.id}`, { method: 'DELETE' });
    if (!response.ok) {
      setContacts(prev);
      setTotal((t) => t + 1);
      toast.error('La suppression a échoué.');
      return;
    }
    toast.success('Contact supprimé');
    loadContacts(true);
  }

  async function bulkAction(action: 'tag' | 'unsubscribe' | 'activate' | 'delete') {
    if (!selected.length) return;
    if (action === 'delete' && !window.confirm(`Supprimer ${selected.length} contact(s) sélectionné(s) ?`)) return;
    let tagName: string | undefined;
    if (action === 'tag') {
      tagName = window.prompt('Nom du tag à ajouter :')?.trim();
      if (!tagName) return;
    }
    setBulkBusy(true);
    const response = await fetch('/api/contacts/bulk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: selected, action, tagName }),
    });
    const data = await response.json().catch(() => ({}));
    setBulkBusy(false);
    if (!response.ok) { toast.error(data.error ?? 'Action groupée impossible.'); return; }
    toast.success(
      action === 'delete'
        ? `${selected.length} contact(s) supprimé(s)`
        : action === 'unsubscribe'
          ? `${selected.length} contact(s) désabonné(s)`
          : 'Mise à jour effectuée',
    );
    loadContacts(true);
  }

  function exportCsv() {
    const search = new URLSearchParams();
    if (query) search.set('q', query);
    if (status) search.set('status', status);
    if (tag) search.set('tag', tag);
    if (listId) search.set('listId', listId);
    if (roleOnly) search.set('role', 'true');
    window.location.href = `/api/contacts/export?${search.toString()}`;
  }

  return (
    <div className="workspace-stack contacts-workspace">
      <header className="page-hero">
        <div className="page-hero-copy">
          <span className="eyebrow text-teal">BASE AUDIENCE · RGPD</span>
          <h1>Contacts</h1>
          <p>Visualisez, modifiez, organisez et segmentez facilement vos clients et prospects.</p>
        </div>
        <div className="hero-actions">
          <button className="button-secondary" type="button" onClick={exportCsv}>
            <Download size={15} /> Exporter CSV
          </button>
          <button className="button-secondary" type="button" onClick={() => setListDialogOpen(true)}>
            <FolderPlus size={15} /> Nouvelle liste
          </button>
          <Link href="/contacts/import" className="button-secondary">
            <Upload size={15} /> Importer
          </Link>
          <button className="button-primary" type="button" onClick={() => { setEditing(null); setDialogOpen(true); }}>
            <UserPlus size={15} /> Ajouter un contact
          </button>
        </div>
      </header>

      <section className="contacts-kpi-strip" aria-label="Résumé des contacts">
        <button type="button" className={`contacts-kpi-card ${!status && !roleOnly ? 'is-active' : ''}`} onClick={() => { setStatus(''); setRoleOnly(false); setPage(1); }}>
          <span className="contacts-kpi-label">Total base</span>
          <strong>{stats.total.toLocaleString('fr-FR')}</strong>
        </button>
        <button type="button" className={`contacts-kpi-card tone-ok ${status === 'ACTIVE' ? 'is-active' : ''}`} onClick={() => { setStatus('ACTIVE'); setRoleOnly(false); setPage(1); }}>
          <span className="contacts-kpi-label">Actifs</span>
          <strong>{stats.active.toLocaleString('fr-FR')}</strong>
        </button>
        <button type="button" className={`contacts-kpi-card tone-muted ${status === 'UNSUBSCRIBED' ? 'is-active' : ''}`} onClick={() => { setStatus('UNSUBSCRIBED'); setRoleOnly(false); setPage(1); }}>
          <span className="contacts-kpi-label">Désabonnés</span>
          <strong>{stats.unsubscribed.toLocaleString('fr-FR')}</strong>
        </button>
        <button type="button" className={`contacts-kpi-card tone-warn ${status === 'BOUNCED' ? 'is-active' : ''}`} onClick={() => { setStatus('BOUNCED'); setRoleOnly(false); setPage(1); }}>
          <span className="contacts-kpi-label">En rebond</span>
          <strong>{stats.bounced.toLocaleString('fr-FR')}</strong>
        </button>
        <button type="button" className={`contacts-kpi-card tone-bad ${status === 'COMPLAINED' ? 'is-active' : ''}`} onClick={() => { setStatus('COMPLAINED'); setRoleOnly(false); setPage(1); }}>
          <span className="contacts-kpi-label">Plaintes</span>
          <strong>{stats.complained.toLocaleString('fr-FR')}</strong>
        </button>
        <button type="button" className={`contacts-kpi-card tone-role ${roleOnly ? 'is-active' : ''}`} onClick={() => { setRoleOnly(!roleOnly); setStatus(''); setPage(1); }}>
          <span className="contacts-kpi-label">Génériques</span>
          <strong>{stats.flagged.toLocaleString('fr-FR')}</strong>
        </button>
      </section>

      <section className="toolbar-card">
        <div className="contacts-search-bar">
          <div className="search-input-wrap">
            <Search size={17} aria-hidden="true" />
            <input
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder="Rechercher par nom, prénom ou e-mail…"
              aria-label="Rechercher un contact"
            />
            {queryInput && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => { setQueryInput(''); setQuery(''); setPage(1); }}
                aria-label="Effacer la recherche"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Filtrer par statut">
            <option value="">Tous les statuts</option>
            <option value="ACTIVE">Actifs</option>
            <option value="UNSUBSCRIBED">Désabonnés</option>
            <option value="BOUNCED">En rebond</option>
            <option value="COMPLAINED">Plaintes</option>
          </select>
          <select value={listId} onChange={(event) => { setListId(event.target.value); setPage(1); }} aria-label="Filtrer par liste">
            <option value="">Toutes les listes</option>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.name} ({list.contactCount ?? 0})
              </option>
            ))}
          </select>
          <select value={tag} onChange={(event) => { setTag(event.target.value); setPage(1); }} aria-label="Filtrer par tag">
            <option value="">Tous les tags</option>
            {availableTags.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          {activeFilters && (
            <button className="button-subtle" type="button" onClick={resetFilters}>
              <X size={14} /> Effacer
            </button>
          )}
        </div>

        {(segments.length > 0 || activeFilters) && (
          <div className="segment-bar">
            <span className="segment-label">Segments :</span>
            {segments.map((segment) => (
              <button className="segment-chip" key={segment.id} type="button" onClick={() => applySegment(segment)}>
                {segment.name}
              </button>
            ))}
            {activeFilters && (
              <button className="segment-save" type="button" onClick={saveSegment}>
                + Enregistrer cette vue
              </button>
            )}
          </div>
        )}
      </section>

      {selected.length > 0 && (
        <section className="bulk-bar" aria-live="polite">
          <div className="bulk-count">
            <strong>{selected.length}</strong> contact{selected.length > 1 ? 's' : ''} sélectionné{selected.length > 1 ? 's' : ''}
          </div>
          <div className="bulk-actions">
            <button type="button" disabled={bulkBusy} onClick={() => bulkAction('tag')}>
              <Tag size={14} /> Ajouter un tag
            </button>
            <button type="button" disabled={bulkBusy} onClick={() => bulkAction('activate')}>
              Marquer actif
            </button>
            <button type="button" disabled={bulkBusy} onClick={() => bulkAction('unsubscribe')}>
              Désabonner
            </button>
            <button type="button" className="danger-action" disabled={bulkBusy} onClick={() => bulkAction('delete')}>
              <Trash2 size={14} /> Supprimer
            </button>
          </div>
        </section>
      )}

      <section className="card-surface table-card">
        <div className="contacts-table-meta">
          <div className="contacts-result-count">
            <strong>{total.toLocaleString('fr-FR')}</strong> contact{total > 1 ? 's' : ''}
            {total > 0 && <span className="contacts-range-text">· affichage {startIndex}–{endIndex}</span>}
            {refreshing && <span className="contacts-loading-pill">Actualisation…</span>}
          </div>
          <label className="contacts-pagesize">
            <span>Par page</span>
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        </div>

        <div className="table-scroll">
          <table className={`contacts-table ${refreshing ? 'is-refreshing' : ''}`}>
            <thead>
              <tr>
                <th className="check-col">
                  <input
                    type="checkbox"
                    aria-label="Tout sélectionner"
                    checked={allChecked}
                    onChange={(event) => setSelected(event.target.checked ? contacts.map((item) => item.id) : [])}
                  />
                </th>
                <th className="col-contact">Contact</th>
                <th className="col-status">Statut</th>
                <th className="col-lists">Listes</th>
                <th className="col-tags">Tags</th>
                <th className="col-consent">Consentement</th>
                <th className="col-engagement">Engagement</th>
                <th className="actions-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {initialLoading ? (
                Array.from({ length: 5 }).map((_, index) => (
                  <tr key={index}>
                    <td colSpan={8}><div className="skeleton-row" /></td>
                  </tr>
                ))
              ) : contacts.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="empty-state">
                      <div className="empty-icon"><Users size={28} /></div>
                      <h2>{activeFilters ? 'Aucun contact ne correspond' : 'Votre base est vide pour le moment'}</h2>
                      <p>
                        {activeFilters
                          ? 'Modifiez ou effacez les filtres ci-dessus pour retrouver vos contacts.'
                          : 'Importez votre fichier CSV ou Excel, ou ajoutez un premier contact manuellement.'}
                      </p>
                      <div className="empty-actions">
                        {activeFilters ? (
                          <button className="button-secondary" type="button" onClick={resetFilters}>Effacer les filtres</button>
                        ) : (
                          <Link className="button-primary" href="/contacts/import"><Upload size={15} /> Importer un fichier</Link>
                        )}
                        <button className="button-secondary" type="button" onClick={() => { setEditing(null); setDialogOpen(true); }}>
                          <UserPlus size={15} /> Ajouter un contact
                        </button>
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                contacts.map((contact) => {
                  const fullName = contactDisplayName(contact);
                  const visibleTags = contact.tags.slice(0, 3);
                  const hiddenTagsCount = Math.max(0, contact.tags.length - visibleTags.length);
                  const contactLists = contact.lists ?? [];
                  return (
                    <tr key={contact.id} className={selected.includes(contact.id) ? 'is-selected' : ''}>
                      <td className="check-col">
                        <input
                          type="checkbox"
                          aria-label={`Sélectionner ${contact.email}`}
                          checked={selected.includes(contact.id)}
                          onChange={(event) =>
                            setSelected((current) =>
                              event.target.checked ? [...current, contact.id] : current.filter((id) => id !== contact.id),
                            )
                          }
                        />
                      </td>
                      <td className="col-contact">
                        <button
                          type="button"
                          className="contact-cell-btn"
                          onClick={() => { setEditing(contact); setDialogOpen(true); }}
                          title="Cliquer pour modifier ce contact"
                        >
                          <span className="contact-avatar">{contactInitials(contact)}</span>
                          <span className="contact-identity">
                            <strong>{fullName}</strong>
                            <span>{contact.email}</span>
                            {contact.isRoleAddress && <em className="role-flag">Générique</em>}
                          </span>
                        </button>
                      </td>
                      <td className="col-status">
                        <span className={`status-pill status-${contact.status.toLowerCase()}`}>
                          <span className="status-dot" />
                          {statusLabel(contact.status)}
                        </span>
                      </td>
                      <td className="col-lists">
                        <div className="tag-list">
                          {contactLists.length > 0 ? (
                            contactLists.map((item) => (
                              <span key={item.id} className="list-pill">{item.name}</span>
                            ))
                          ) : (
                            <span className="muted-dash">Aucune</span>
                          )}
                        </div>
                      </td>
                      <td className="col-tags">
                        <div className="tag-list">
                          {visibleTags.length > 0 ? (
                            visibleTags.map((item) => (
                              <span key={item.id} className="tag-chip">{item.name}</span>
                            ))
                          ) : (
                            <span className="muted-dash">—</span>
                          )}
                          {hiddenTagsCount > 0 && (
                            <span className="tag-more" title={contact.tags.slice(3).map((t) => t.name).join(', ')}>
                              +{hiddenTagsCount}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="col-consent consent-cell">
                        <strong>{contact.consentSource || 'Non renseigné'}</strong>
                        <span>
                          {contact.consentAt
                            ? new Date(contact.consentAt).toLocaleDateString('fr-FR')
                            : 'Date manquante'}
                        </span>
                      </td>
                      <td className="col-engagement">
                        <div className="engagement-meter">
                          <div className="engagement-bar" aria-hidden="true">
                            <span style={{ width: `${Math.min(100, Math.max(0, contact.engagementScore))}%` }} />
                          </div>
                          <strong>{contact.engagementScore}/100</strong>
                        </div>
                      </td>
                      <td className="actions-col">
                        <div className="row-actions row-actions-visible">
                          <button
                            type="button"
                            className="row-action-edit"
                            onClick={() => { setEditing(contact); setDialogOpen(true); }}
                            title={`Modifier ${contact.email}`}
                          >
                            <Pencil size={13} /> Modifier
                          </button>
                          <button
                            type="button"
                            className="row-action-delete"
                            onClick={() => deleteContact(contact)}
                            title={`Supprimer ${contact.email}`}
                            aria-label={`Supprimer ${contact.email}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <footer className="table-footer">
          <span>
            {total === 0 ? 'Aucun résultat' : `Page ${page} sur ${pages} · ${total.toLocaleString('fr-FR')} contact${total > 1 ? 's' : ''} au total`}
          </span>
          <div className="pagination">
            <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>
              <ChevronLeft size={15} /> Précédent
            </button>
            <span className="pagination-current">{page} / {pages}</span>
            <button type="button" disabled={page >= pages} onClick={() => setPage((value) => Math.min(pages, value + 1))}>
              Suivant <ChevronRight size={15} />
            </button>
          </div>
        </footer>
      </section>

      <section className="callout-card">
        <div className="callout-card-icon"><Sparkles size={20} /></div>
        <div className="callout-card-body">
          <strong>Conseil de délivrabilité</strong>
          <p>Utilisez les filtres et les tags pour cibler vos clients actifs avant chaque envoi ou test anti-spam.</p>
        </div>
        <Link href="/campaigns" className="button-secondary">Créer une campagne</Link>
      </section>

      {dialogOpen && (
        <ContactDialog
          contact={editing}
          lists={lists}
          onClose={() => { setDialogOpen(false); setEditing(null); }}
          onSaved={() => { loadContacts(true); }}
        />
      )}
      {listDialogOpen && (
        <ListDialog
          onClose={() => setListDialogOpen(false)}
          onCreated={() => { loadContacts(true); }}
        />
      )}
    </div>
  );
}
