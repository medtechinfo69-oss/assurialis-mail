'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, LoaderCircle, ShieldCheck } from 'lucide-react';

type State = 'checking' | 'ready' | 'submitting' | 'success' | 'error';

export function VerifySenderClient() {
  const [state, setState] = useState<State>('checking');
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('Préparation de la confirmation sécurisée…');

  useEffect(() => {
    const url = new URL(window.location.href);
    const value = url.searchParams.get('token') || '';
    window.history.replaceState(null, '', '/verify-sender');
    if (!/^[a-f0-9]{64}$/i.test(value)) {
      setState('error');
      setMessage('Le lien est incomplet ou invalide. Demandez un nouveau message de confirmation à votre administrateur.');
      return;
    }
    setToken(value);
    setState('ready');
    setMessage('Confirmez que vous contrôlez cette adresse e-mail. Le lien est à usage unique et expire sous 24 heures.');
  }, []);

  async function confirm() {
    if (!token || state !== 'ready') return;
    setState('submitting');
    try {
      const response = await fetch('/api/senders/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
        cache: 'no-store',
      });
      const body = await response.json().catch(() => ({}));
      setToken('');
      setState(response.ok ? 'success' : 'error');
      setMessage(typeof body.message === 'string' ? body.message : typeof body.error === 'string' ? body.error : 'Impossible de confirmer ce lien.');
    } catch {
      setState('error');
      setMessage('Une erreur réseau est survenue. Demandez un nouveau lien à votre administrateur.');
    }
  }

  const Icon = state === 'success' ? CheckCircle2 : state === 'error' ? AlertTriangle : state === 'submitting' || state === 'checking' ? LoaderCircle : ShieldCheck;
  return (
    <main className="sender-verify-page">
      <section className="sender-verify-card">
        <Link href="/login" aria-label="Assurialis — connexion">
          <Image src="/assurialis-logo.jpg" alt="Assurialis — L’assurance en toute confiance" width={220} height={145} priority />
        </Link>
        <div className={`sender-verify-icon sender-verify-${state}`}><Icon size={26} className={state === 'submitting' || state === 'checking' ? 'spin' : ''} /></div>
        <span className="eyebrow"><ShieldCheck size={14} /> ESPACE EXPÉDITEUR</span>
        <h1>{state === 'success' ? 'Adresse confirmée' : state === 'error' ? 'Confirmation impossible' : state === 'ready' ? 'Confirmer cette adresse' : state === 'submitting' ? 'Confirmation en cours' : 'Préparation du lien'}</h1>
        <p>{message}</p>
        {state === 'ready' && <button className="button-primary sender-verify-link" onClick={() => void confirm()}>Confirmer mon adresse</button>}
        {state === 'submitting' && <button className="button-primary sender-verify-link" disabled><LoaderCircle size={15} className="spin" /> Vérification…</button>}
        {(state === 'success' || state === 'error') && <Link href="/login" className="button-primary sender-verify-link">Retour à la connexion</Link>}
        <small>Assurialis · L’assurance en toute confiance</small>
      </section>
    </main>
  );
}
