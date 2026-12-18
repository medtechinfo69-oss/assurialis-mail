'use client';

import { FormEvent, useEffect, useState } from 'react';
import { AlertCircle, CalendarCheck, CheckCircle2, LoaderCircle, Pencil, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import type { ContactListView, ContactView } from '@/types/contact';

const statusOptions = [
  ['ACTIVE', 'Actif'],
  ['UNSUBSCRIBED', 'Désabonné'],
  ['BOUNCED', 'En rebond'],
  ['COMPLAINED', 'Plainte'],
] as const;

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

export function ContactDialog({
  contact,
  lists,
  onClose,
  onSaved,
}: {
  contact?: ContactView | null;
  lists: ContactListView[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [email, setEmail] = useState(contact?.email ?? '');
  const [phone, setPhone] = useState(contact?.phone ?? '');
  const [consentTextVersion, setConsentTextVersion] = useState(contact?.consentTextVersion ?? '');
  const [prenom, setPrenom] = useState(contact?.prenom ?? '');
  const [nom, setNom] = useState(contact?.nom ?? '');
  const [status, setStatus] = useState<ContactView['status']>(contact?.status ?? 'ACTIVE');
  const [consentSource, setConsentSource] = useState(contact?.consentSource ?? (contact ? '' : 'Ajout manuel'));
  const [consentAt, setConsentAt] = useState(
    contact?.consentAt ? new Date(contact.consentAt).toISOString().slice(0, 10) : (contact ? '' : todayIsoDate()),
  );
  const [tagText, setTagText] = useState(contact?.tags.map((tag) => tag.name).join(', ') ?? '');
  const [selectedListIds, setSelectedListIds] = useState<string[]>(
    contact?.lists?.map((l) => l.id) ?? [],
  );

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  function toggleList(id: string) {
    setSelectedListIds((curr) => (curr.includes(id) ? curr.filter((x) => x !== id) : [...curr, id]));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFormError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setFormError('Veuillez renseigner une adresse e-mail valide.');
      return;
    }
    if (status === 'ACTIVE' && (!consentSource.trim() || !consentAt)) {
      setFormError('Pour garder un contact « Actif », indiquez la source et la date du consentement (ou cliquez sur « Aujourd’hui »).');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        email: cleanEmail,
        phone: phone.trim() || null,
        consentTextVersion: consentTextVersion.trim() || null,
        prenom: prenom.trim(),
        nom: nom.trim(),
        status,
        consentSource: consentSource.trim() || null,
        consentAt: consentAt ? new Date(`${consentAt}T12:00:00.000Z`).toISOString() : null,
        tagNames: Array.from(new Set(tagText.split(',').map((item) => item.trim()).filter(Boolean))),
        listIds: selectedListIds,
      };
      const response = await fetch(contact ? `/api/contacts/${contact.id}` : '/api/contacts', {
        method: contact ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const msg = typeof data.error === 'string' ? data.error : 'Impossible d’enregistrer ce contact.';
        setFormError(msg);
        toast.error(msg);
        return;
      }
      toast.success(contact ? 'Contact mis à jour avec succès !' : 'Nouveau contact ajouté !');
      onSaved();
      onClose();
    } catch {
      const msg = 'Erreur réseau — vérifiez votre connexion et réessayez.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="contact-dialog modal-card" role="dialog" aria-modal="true" aria-labelledby="contact-dialog-title">
        <div className="modal-header">
          <div className="contact-modal-title-row">
            <span className="contact-modal-badge">{contact ? <Pencil size={20} /> : <UserPlus size={20} />}</span>
            <div>
              <span className="eyebrow text-teal">{contact ? 'ÉDITION DU CONTACT' : 'NOUVEAU CONTACT'}</span>
              <h2 id="contact-dialog-title">{contact ? 'Modifier le contact' : 'Ajouter un contact'}</h2>
              <p>{contact ? contact.email : 'Renseignez les coordonnées et le consentement RGPD du contact.'}</p>
            </div>
          </div>
          <button className="modal-close" type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
        </div>

        <form onSubmit={submit} className="contact-form">
          {formError && (
            <div className="contact-form-error" role="alert">
              <AlertCircle size={17} />
              <span>{formError}</span>
            </div>
          )}

          <div className="form-grid">
            <div className="form-field form-span-2">
              <label htmlFor="contact-email">Adresse e-mail <span className="required-star">*</span></label>
              <input
                id="contact-email"
                type="email"
                autoComplete="email"
                placeholder="prenom.nom@exemple.fr"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="contact-first">Prénom</label>
              <input id="contact-first" placeholder="Marie" value={prenom} onChange={(event) => setPrenom(event.target.value)} />
            </div>
            <div className="form-field">
              <label htmlFor="contact-last">Nom</label>
              <input id="contact-last" placeholder="Dupont" value={nom} onChange={(event) => setNom(event.target.value)} />
            </div>

            <div className="form-field form-span-2">
              <label htmlFor="contact-phone">Téléphone mobile <span className="field-hint">(format international, ex. +216…)</span></label>
              <input id="contact-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+21612345678" value={phone} onChange={(event) => setPhone(event.target.value)} />
            </div>

            <div className="form-field">
              <label htmlFor="contact-status">Statut</label>
              <select id="contact-status" value={status} onChange={(event) => setStatus(event.target.value as ContactView['status'])}>
                {statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="contact-tags">Tags <span className="field-hint">(séparés par virgules)</span></label>
              <input id="contact-tags" placeholder="Particuliers, Auto, À rappeler" value={tagText} onChange={(event) => setTagText(event.target.value)} />
            </div>

            <div className="form-field form-span-2">
              <label>Listes associées <span className="field-hint">(cochez une ou plusieurs listes)</span></label>
              {lists.length > 0 ? (
                <div className="contact-list-checkboxes">
                  {lists.map((list) => {
                    const checked = selectedListIds.includes(list.id);
                    return (
                      <label key={list.id} className={`contact-list-chip ${checked ? 'is-checked' : ''}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleList(list.id)} />
                        <span>{list.name}</span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="field-empty-hint">Aucune liste créée pour l’instant.</p>
              )}
            </div>

            <div className="form-field form-span-2">
              <label htmlFor="contact-sms-consent-version">Version du texte de consentement SMS <span className="field-hint">(nécessaire pour inclure ce contact dans une campagne SMS)</span></label>
              <input id="contact-sms-consent-version" maxLength={120} placeholder="Ex. sms-opt-in-v1" value={consentTextVersion} onChange={(event) => setConsentTextVersion(event.target.value)} />
            </div>

            <div className="form-field">
              <label htmlFor="contact-consent-source">
                Source du consentement {status === 'ACTIVE' && <span className="required-star">*</span>}
              </label>
              <input
                id="contact-consent-source"
                placeholder="Ex. Ajout manuel, Formulaire web, Contrat"
                value={consentSource}
                onChange={(event) => setConsentSource(event.target.value)}
              />
            </div>

            <div className="form-field">
              <label htmlFor="contact-consent-date" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span>Date du consentement {status === 'ACTIVE' && <span className="required-star">*</span>}</span>
                <button
                  type="button"
                  className="inline-quick-btn"
                  onClick={() => {
                    setConsentAt(todayIsoDate());
                    if (!consentSource.trim()) setConsentSource('Ajout manuel');
                  }}
                >
                  <CalendarCheck size={12} /> Aujourd’hui
                </button>
              </label>
              <input id="contact-consent-date" type="date" value={consentAt} onChange={(event) => setConsentAt(event.target.value)} />
            </div>
          </div>

          <div className="form-privacy-note">
            <span className="privacy-dot" />
            <span>Un téléphone E.164 et la version du consentement SMS sont requis avant d’inclure un contact dans une campagne SMS.</span>
          </div>

          <div className="modal-actions">
            <button className="button-secondary" type="button" onClick={onClose}>Annuler</button>
            <button className="button-primary" disabled={saving} type="submit">
              {saving ? <LoaderCircle size={15} className="campaign-spin" /> : <CheckCircle2 size={15} />}
              {saving ? 'Enregistrement…' : contact ? 'Enregistrer les modifications' : 'Ajouter le contact'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
