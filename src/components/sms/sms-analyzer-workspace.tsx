'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { AlertTriangle, CheckCircle2, LoaderCircle, MessageSquareText, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { SmsAnalysisResult } from '@/lib/sms-analysis';

export function SmsAnalyzerWorkspace() {
  const [message, setMessage] = useState('Bonjour, votre dossier est prêt. Consultez les détails sur notre site officiel. STOP SMS');
  const [senderId, setSenderId] = useState('Assurialis');
  const [analysis, setAnalysis] = useState<SmsAnalysisResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function analyze(event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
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

  function rejectDraft() {
    setMessage('');
    setAnalysis(null);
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
          <div className="heading-actions">
            <button type="submit" className="button-primary" disabled={busy || !message.trim()}>{busy ? <LoaderCircle size={16} className="campaign-spin" /> : <ShieldCheck size={16} />}Analyser le SMS</button>
            <button type="button" className="button-secondary" onClick={rejectDraft}>Rejeter le brouillon</button>
          </div>
        </form>

        <div className="card-surface spam-card">
          {analysis ? <>
            <div className={`spam-score-hero score-${analysis.level} sms-analysis-hero`}>
              <div className="sms-score-block">
                <div className="spam-score-badge"><strong>{analysis.score}</strong><span>/100</span></div>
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
            {analysis.decision !== 'send' && <p className="sms-feedback" style={{ marginTop: 16 }}>Corrigez le brouillon et relancez l’analyse; le résultat ne recommande pas l’envoi.</p>}
          </> : <div className="analytics-panel-empty"><ShieldAlert size={20} /><span>Lancez l’analyse pour afficher le score et les recommandations.</span></div>}
          <p className="sms-webhook-note"><strong>Décision</strong><span>Le score est une estimation locale basée sur des règles simples. Un score favorable n’assure ni l’acceptation SMS.to ni la livraison.</span></p>
        </div>
      </div>
    </div>
  );
}
