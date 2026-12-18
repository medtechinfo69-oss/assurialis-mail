'use client';

import { FormEvent, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import type { ContactListView, ContactView } from '@/types/contact';

const statusOptions = [
  ['ACTIVE', 'Actif'], ['UNSUBSCRIBED', 'Désabonné'], ['BOUNCED', 'En rebond'], ['COMPLAINED', 'Plainte'],
] as const;

export function ContactDialog({ contact, lists, onClose, onSaved }: { contact?: ContactView | null; lists: ContactListView[]; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [email, setEmail] = useState(contact?.email ?? '');
  const [phoneNumber, setPhoneNumber] = useState(contact?.phoneNumber ?? '');
  const [prenom, setPrenom] = useState(contact?.prenom ?? '');
  const [nom, setNom] = useState(contact?.nom ?? '');
  const [status, setStatus] = useState<ContactView['status']>(contact?.status ?? 'ACTIVE');
  const [consentSource, setConsentSource] = useState(contact?.consentSource ?? '');
  const [consentAt, setConsentAt] = useState(contact?.consentAt ? new Date(contact.consentAt).toISOString().slice(0, 10) : '');
  const [tagText, setTagText] = useState(contact?.tags.map((tag) => tag.name).join(', ') ?? '');
  const [listId, setListId] = useState(contact?.lists?.[0]?.id ?? '');

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const payload = {
      email,
      phoneNumber: phoneNumber || null,
      prenom,
      nom,
      status,
      consentSource,
      consentAt: consentAt ? new Date(`${consentAt}T12:00:00.000Z`).toISOString() : null,
      tagNames: tagText.split(',').map((item) => item.trim()).filter(Boolean),
      listIds: listId ? [listId] : [],
    };
    const response = await fetch(contact ? `/api/contacts/${contact.id}` : '/api/contacts', {
      method: contact ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    setSaving(false);
    if (!response.ok) { toast.error(data.error ?? 'Impossible d’enregistrer ce contact.'); return; }
    toast.success(contact ? 'Contact mis à jour' : 'Contact ajouté');
    onSaved();
    onClose();
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="contact-dialog modal-card" role="dialog" aria-modal="true" aria-labelledby="contact-dialog-title">
      <div className="modal-header"><div><span className="eyebrow text-teal">CARNET DE CONTACTS</span><h2 id="contact-dialog-title">{contact ? 'Modifier le contact' : 'Ajouter un contact'}</h2><p>Les informations de consentement vous aident à garder une base saine.</p></div><button className="modal-close" onClick={onClose} aria-label="Fermer"><X size={19} /></button></div>
      <form onSubmit={submit} className="contact-form">
        <div className="form-grid">
          <div className="form-field form-span-2"><label htmlFor="contact-email">Adresse e-mail <span className="required-star">*</span></label><input id="contact-email" type="email" autoComplete="email" placeholder="prenom.nom@exemple.fr" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
          <div className="form-field form-span-2"><label htmlFor="contact-phone">Téléphone (E.164)</label><input id="contact-phone" type="tel" autoComplete="tel" placeholder="+33612345678" pattern="\\+[1-9][0-9]{7,14}" value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} /></div>
          <div className="form-field"><label htmlFor="contact-first">Prénom</label><input id="contact-first" placeholder="Prénom" value={prenom} onChange={(event) => setPrenom(event.target.value)} /></div>
          <div className="form-field"><label htmlFor="contact-last">Nom</label><input id="contact-last" placeholder="Nom" value={nom} onChange={(event) => setNom(event.target.value)} /></div>
          <div className="form-field"><label htmlFor="contact-status">Statut</label><select id="contact-status" value={status} onChange={(event) => setStatus(event.target.value as ContactView['status'])}>{statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="form-field"><label htmlFor="contact-list">Liste</label><select id="contact-list" value={listId} onChange={(event) => setListId(event.target.value)}><option value="">Aucune liste</option>{lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}</select></div>
          <div className="form-field form-span-2"><label htmlFor="contact-tags">Tags <span className="field-hint">séparés par des virgules</span></label><input id="contact-tags" placeholder="Particuliers, À rappeler" value={tagText} onChange={(event) => setTagText(event.target.value)} /></div>
          <div className="form-field"><label htmlFor="contact-consent-source">Source du consentement {status === 'ACTIVE' && <span className="required-star">*</span>}</label><input id="contact-consent-source" placeholder="Formulaire web, contrat…" value={consentSource} onChange={(event) => setConsentSource(event.target.value)} required={status === 'ACTIVE'} /></div>
          <div className="form-field"><label htmlFor="contact-consent-date">Date du consentement {status === 'ACTIVE' && <span className="required-star">*</span>}</label><input id="contact-consent-date" type="date" value={consentAt} onChange={(event) => setConsentAt(event.target.value)} required={status === 'ACTIVE'} /></div>
        </div>
        <div className="form-privacy-note"><span className="privacy-dot" /><span>Ajoutez uniquement des personnes que vous êtes autorisé à contacter.</span></div>
        <div className="modal-actions"><button className="button-secondary" type="button" onClick={onClose}>Annuler</button><button className="button-primary" disabled={saving} type="submit">{saving ? 'Enregistrement…' : contact ? 'Enregistrer les modifications' : 'Ajouter le contact'}</button></div>
      </form>
    </section>
  </div>;
}
