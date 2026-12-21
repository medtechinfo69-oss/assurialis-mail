'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, LoaderCircle, MessageSquareText, Send, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { SmsAnalysisResult } from '@/lib/sms-analysis';

type Contact = { id: string; prenom: string; nom: string; email: string; phone: string | null; consentAt: string | null; consentSource: string | null; consentTextVersion: string | null };
type ProviderRow = { channel: string; provider: string; configured: boolean; isDefault: boolean };
type CreateResult = { sentImmediately?: number; immediateFailures?: number; immediateErrors?: string[]; campaign?: { id: string }; error?: string };

export function SmsAnalyzerWorkspace() {
  const [message, setMessage] = useState('Bonjour, votre dossier est prêt. Consultez les détails sur notre site officiel. STOP SMS');
  const [senderId, setSenderId] = useState('Assurialis');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactId, setContactId] = useState('');
  const [analysis, setAnalysis] = useState<SmsAnalysisResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [providerReady, setProviderReady] = useState(false);
  const [sendFeedback, setSendFeedback] = useState('');

  useEffect(() => {
    const params = new URLSearchParams({ page: '1', pageSize: '100' });
    void Promise.all([
      fetch(`/api/contacts?${params}`).then((res) => res.json()),
      fetch('/api/settings/providers').then((res) => res.json()),
    ]).then(([contactData, providerData]: [{ contacts?: Contact[] }, { providers?: ProviderRow[] }]) => {
      setContacts(contactData.contacts ?? []);
      setProviderReady(Boolean(providerData.providers?.some((p) => p.channel === 'sms' && p.provider === 'sms_to' && p.configured && p.isDefault)));
    }).catch(() => toast.error('Impossible de charger les contacts ou la configuration SMS.to.'));
  }, []);

  const eligibleContacts = useMemo(() => contacts.filter((contact) => Boolean(contact.phone && contact.consentAt && contact.consentSource && contact.consentTextVersion)), [contacts]);
  const selectedContact = eligibleContacts.find((contact) => contact.id === contactId);

  async function analyze(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setSendFeedback('');
    try {
      const response = await fetch('/api/sms/analyze', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message, senderId }),
      });
      const payload = await response.json() as { analysis?: SmsAnalysisResult; error?: string };
      if (!response.ok || !payload.analysis) throw new Error(payload.error ?? 'Analyse impossible.');
      setAnalysis(payload.analysis);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erreur lors de l’analyse SMS.');
    } finally {
      setBusy(false);
    }
  }

  async function sendToSelectedContact() {
    if (!selectedContact || !analysis || analysis.decision !== 'send') return;
    if (!window.confirm(`Envoyer maintenant ce SMS à ${selectedContact.phone} ? L’envoi peut entraîner des frais SMS.to.`)) return;
    setSending(true);
    setSendFeedback('');
    try {
      const response = await fetch('/api/sms/campaigns', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: `Test SMS analysé · ${new Date().toLocaleDateString('fr-FR')}`,
          message, senderId, contactIds: [selectedContact.id],
        }),
      });
      const result = await response.json() as CreateResult;
      if (!response.ok) throw new Error(result.error ?? 'SMS refusé par les contrôles de campagne.');
      if (result.sentImmediately) {
        setSendFeedback('L’API SMS.to a accepté le message. Ce statut ne confirme pas encore sa livraison sur le téléphone.');
        toast.success('Demande acceptée par SMS.to. Vérifiez le statut de livraison chez le fournisseur.');
      } else {
        const reason = result.immediateErrors?.[0] ?? 'Le message n’a pas été envoyé immédiatement.';
        throw new Error(reason);
      }
    } catch (error) {
      setSendFeedback(error instanceof Error ? error.message : 'Échec de l’envoi.');
      toast.error('SMS non envoyé', { description: error instanceof Error ? error.message : 'Vérifiez la configuration SMS.to.' });
    } finally {
      setSending(false);
    }
  }

  function rejectDraft() {
    setMessage('');
    setAnalysis(null);
    setSendFeedback('Brouillon rejeté; aucun SMS n’a été envoyé.');
  }

  return (
    <div className="page-wrap spam-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow text-teal"><span className="eyebrow-dot" /> ANALYSE SMS</div>
          <h1>Contrôlez votre SMS avant l’envoi.</h1>
          <p>Analyse heuristique du contenu et du Sender ID. Elle signale des risques connus, mais ne prédit pas ni ne garantit le filtrage opérateur.</p>
        </div>
        <div className="heading-actions"><Link className="button-secondary" href="/sms">Campagnes SMS</Link></div>
      </div>

      {!providerReady && <div className="sms-webhook-note"><strong>SMS.to n’est pas configuré</strong><span>Vous pouvez analyser le contenu, mais l’envoi est désactivé. Configurez la clé API dans <Link href="/sms">Campagnes SMS</Link>.</span></div>}

      <div className="spam-grid">
        <form className="card-surface spam-card" onSubmit={(event) => void analyze(event)}>
          <div className="settings-card-head"><div><span className="eyebrow text-teal">BROUILLON SMS</span><h2>Message à analyser</h2></div><MessageSquareText size={20} /></div>
          <div className="form-field">
            <label htmlFor="sms-analysis-sender">Sender ID</label>
            <input id="sms-analysis-sender" required maxLength={12} value={senderId} onChange={(event) => { setSenderId(event.target.value.replace(/^\+/, '')); setAnalysis(null); }} placeholder="Assurialis" />
          </div>
          <div className="form-field">
            <label htmlFor="sms-analysis-body">Texte du SMS ({message.length}/1900)</label>
            <textarea id="sms-analysis-body" required maxLength={1900} rows={8} value={message} onChange={(event) => { setMessage(event.target.value); setAnalysis(null); }} />
            <small>Le texte STOP SMS sera ajouté automatiquement par le service de campagne s’il n’est pas déjà présent.</small>
          </div>
          <div className="form-field">
            <label htmlFor="sms-analysis-recipient">Destinataire consentant (requis pour envoyer)</label>
            <select id="sms-analysis-recipient" value={contactId} onChange={(event) => setContactId(event.target.value)}>
              <option value="">Choisir un contact avec téléphone et consentement documenté</option>
              {eligibleContacts.map((contact) => <option key={contact.id} value={contact.id}>{[contact.prenom, contact.nom].filter(Boolean).join(' ') || contact.email} · {contact.phone}</option>)}
            </select>
            {!eligibleContacts.length && <small>Aucun contact éligible trouvé. Un téléphone E.164 et une preuve de consentement sont requis.</small>}
          </div>
          <div className="heading-actions">
            <button type="submit" className="button-primary" disabled={busy || !message.trim()}>{busy ? <LoaderCircle size={16} className="campaign-spin" /> : <ShieldCheck size={16} />}Analyser le SMS</button>
            <button type="button" className="button-secondary" onClick={rejectDraft}>Rejeter le brouillon</button>
          </div>
        </form>

        <div className="card-surface spam-card">
          {analysis ? <>
            <div className={`spam-score-hero score-${analysis.level} sms-analysis-hero`}>
              <div className="sms-score-block">
                <div className="spam-score-badge" aria-label={`Indice de risque : ${100 - analysis.score} sur 100`}><strong>{100 - analysis.score}</strong><span>/100 risque</span></div>
                <span className={`sms-risk-pill ${analysis.decision === 'send' ? 'is-low' : analysis.decision === 'review' ? 'is-review' : 'is-high'}`}>
                  {analysis.decision === 'send' ? 'RISQUE FAIBLE' : analysis.decision === 'review' ? 'À REVOIR' : 'RISQUE ÉLEVÉ'}
                </span>
              </div>
              <div className="spam-score-copy sms-analysis-verdict">
                <span className="eyebrow text-teal">RÉSULTAT DE L’ANALYSE</span>
                <h2>{analysis.decision === 'send' ? 'Votre SMS peut être envoyé' : analysis.decision === 'review' ? 'Quelques points à revoir' : 'Envoi bloqué · risque élevé'}</h2>
                <p>{analysis.summary}</p>
              </div>
              <div className="sms-segment-summary">
                <span>LONGUEUR ESTIMÉE</span>
                <strong>{analysis.segments}<small>{analysis.segments === 1 ? 'segment' : 'segments'}</small></strong>
                <small>Texte STOP SMS inclus si nécessaire</small>
              </div>
            </div>
            {analysis.triggersFound.length > 0 && <div className="spam-triggers">{analysis.triggersFound.map((word, index) => <span className="trigger-chip" key={`${word}-${index}`}>{word}</span>)}</div>}
            <div className="spam-checks-list">{analysis.checks.map((check) => <div key={check.id} className={`spam-check-item chk-${check.status}`}>
              {check.status === 'pass' ? <CheckCircle2 size={18} color="#158466" /> : check.status === 'warn' ? <AlertTriangle size={18} color="#c18116" /> : <XCircle size={18} color="#c43f48" />}
              <div><strong>{check.label}</strong><small>{check.detail}</small></div><span className="spam-pts">{check.impact === 0 ? 'OK' : `${check.impact} pts`}</span>
            </div>)}</div>
            <div className="heading-actions" style={{ marginTop: 16 }}>
              <button type="button" className="button-primary" disabled={!providerReady || !selectedContact || analysis.decision !== 'send' || sending} onClick={() => void sendToSelectedContact()}>
                {sending ? <LoaderCircle size={16} className="campaign-spin" /> : <Send size={16} />}Envoyer au contact sélectionné
              </button>
              {analysis.decision !== 'send' && <span className="sms-feedback">Corrigez le brouillon et relancez l’analyse; l’envoi est bloqué pour ce score.</span>}
            </div>
          </> : <div className="analytics-panel-empty"><ShieldAlert size={20} /><span>Lancez l’analyse pour afficher le score et les recommandations.</span></div>}
          {sendFeedback && <p className="sms-feedback" role="status">{sendFeedback}</p>}
          <p className="sms-webhook-note"><strong>Décision</strong><span>Le score est une estimation locale basée sur des règles simples. Un score favorable n’assure ni l’acceptation SMS.to ni la livraison. Le bouton d’envoi utilise les vérifications de consentement et de suppression des campagnes SMS.</span></p>
        </div>
      </div>
    </div>
  );
}
