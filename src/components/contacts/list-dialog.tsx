'use client';
import { FormEvent, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
export function ListDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); setSaving(true);
    const response = await fetch('/api/contact-lists', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, description }) });
    const data = await response.json().catch(() => ({})); setSaving(false);
    if (!response.ok) { toast.error(data.error ?? 'Impossible de créer la liste.'); return; }
    toast.success('Liste créée'); onCreated(); onClose();
  }
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="modal-card small-modal" role="dialog" aria-modal="true"><div className="modal-header"><div><span className="eyebrow text-teal">ORGANISATION</span><h2>Nouvelle liste</h2><p>Regroupez vos contacts par besoin ou clientèle.</p></div><button className="modal-close" onClick={onClose} aria-label="Fermer"><X size={19} /></button></div><form onSubmit={submit} className="contact-form"><div className="form-field"><label htmlFor="list-name">Nom de la liste</label><input id="list-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex. Clients habitation" required maxLength={120} /></div><div className="form-field"><label htmlFor="list-description">Description <span className="field-hint">facultatif</span></label><textarea id="list-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Une courte description…" rows={3} /></div><div className="modal-actions"><button className="button-secondary" type="button" onClick={onClose}>Annuler</button><button className="button-primary" disabled={saving} type="submit">{saving ? 'Création…' : 'Créer la liste'}</button></div></form></section></div>;
}
