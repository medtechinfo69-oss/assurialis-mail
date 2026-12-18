'use client';

import { FormEvent, Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

const termsVersion = '2026-12-18-v1';

export default function ConsentPage() {
  return <Suspense fallback={<main className="min-h-screen bg-slate-50 p-8">Chargement…</main>}><ConsentFlow /></Suspense>;
}

function ConsentFlow() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const [valid, setValid] = useState(false);
  const [checked, setChecked] = useState(false);
  const [notice, setNotice] = useState(false);
  const [optIn, setOptIn] = useState(false);
  const [smsOptIn, setSmsOptIn] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch(`/api/consent?token=${encodeURIComponent(token)}`).then(r => r.ok ? r.json() : null).then(data => setValid(Boolean(data?.valid))).catch(() => setValid(false)).finally(() => setChecked(true));
  }, [token]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!notice || !optIn || !valid) return;
    setBusy(true);
    const response = await fetch('/api/consent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, noticeAcknowledged: notice, partnerOptIn: optIn, smsOptIn, termsVersion }) });
    const data = await response.json().catch(() => ({}));
    setStatus(response.ok ? 'Votre choix a été enregistré. Vous pouvez retirer votre accord à tout moment en nous contactant.' : (data.error ?? 'Une erreur est survenue.'));
    if (response.ok) setValid(false);
    setBusy(false);
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900"><section className="mx-auto max-w-xl rounded-2xl border bg-white p-7 shadow-sm"><p className="text-sm font-semibold uppercase tracking-wide text-teal-700">Assurialis · Votre choix</p><h1 className="mt-2 text-2xl font-bold">Accéder au comparatif</h1>{!checked ? <p className="mt-4 text-sm text-slate-600">Vérification du lien sécurisé…</p> : !valid ? <p className="mt-4 text-sm text-slate-600">Ce lien est invalide, expiré ou déjà utilisé. Pour protéger vos données, cette page ne permet pas de saisir une adresse e-mail manuellement.</p> : <><p className="mt-3 text-sm leading-6 text-slate-600">Veuillez lire les deux informations séparément. La seconde autorisation est facultative pour recevoir une mise en relation et n’est pas précochée.</p><form onSubmit={submit} className="mt-6 space-y-5"><label className="flex gap-3 text-sm leading-6"><input type="checkbox" checked={notice} onChange={e => setNotice(e.target.checked)} className="mt-1 h-4 w-4" /><span><strong>Information sur ce message.</strong> Ce premier message est envoyé à titre informatif. Cette mention ne constitue pas une qualification juridique de la campagne.</span></label><label className="flex gap-3 text-sm leading-6"><input type="checkbox" checked={optIn} onChange={e => setOptIn(e.target.checked)} className="mt-1 h-4 w-4" /><span><strong>Accord explicite (facultatif).</strong> J’accepte que mes informations soient transmises et traitées par un partenaire afin d’être recontacté(e) par téléphone et de recevoir des propositions par e-mail.</span></label><label className="flex gap-3 text-sm leading-6"><input type="checkbox" checked={smsOptIn} onChange={e => setSmsOptIn(e.target.checked)} className="mt-1 h-4 w-4" /><span>J’accepte également de recevoir des propositions par SMS. Ce choix est facultatif et distinct de l’accord e-mail/téléphone.</span></label><button disabled={!notice || !optIn || busy} className="w-full rounded-lg bg-teal-700 px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? 'Enregistrement…' : 'Confirmer mon accord'}</button></form></>}{status && <p role="status" className="mt-4 text-sm">{status}</p>}<p className="mt-5 text-xs text-slate-500">La date, l’adresse IP, la version des textes et les choix sont conservés comme preuve.</p></section></main>;
}
