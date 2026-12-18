'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { BUILT_IN_TEMPLATES } from '@/lib/email/templates';
import { extractBodyTextFromBlocks, type SpamAnalysisResult } from '@/lib/spam-checker';

const DEFAULT_TEMPLATE = BUILT_IN_TEMPLATES[0]!;

export function SpamCheckerWorkspace() {
  const [subject, setSubject] = useState(DEFAULT_TEMPLATE.subject);
  const [preheader, setPreheader] = useState(DEFAULT_TEMPLATE.preheader);
  const [fromName, setFromName] = useState('Assurialis');
  const [fromEmail, setFromEmail] = useState('medtechinfo69@gmail.com');
  const [bodyText, setBodyText] = useState(extractBodyTextFromBlocks(DEFAULT_TEMPLATE.blocks));
  const [result, setResult] = useState<SpamAnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const requestRef = useRef<AbortController | null>(null);

  async function runCheck(event?: FormEvent) {
    event?.preventDefault();
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    try {
      const res = await fetch('/api/spam-check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subject, preheader, bodyText, fromEmail, fromName }),
        signal: controller.signal,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Analyse impossible.');
      if (!controller.signal.aborted) setResult(payload.analysis as SpamAnalysisResult);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      toast.error(err instanceof Error ? err.message : 'Erreur lors de l’analyse.');
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void runCheck(); }, 400);
    return () => {
      window.clearTimeout(timer);
      requestRef.current?.abort();
    };
    // Debounce live analysis as the email draft changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, preheader, bodyText, fromEmail, fromName]);

  function loadTemplate(id: string) {
    const tpl = BUILT_IN_TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    setSubject(tpl.subject);
    setPreheader(tpl.preheader);
    setBodyText(extractBodyTextFromBlocks(tpl.blocks));
    toast.success(`Modèle « ${tpl.name} » chargé.`);
  }

  return (
    <motion.div
      className="page-wrap spam-page"
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow text-teal"><span className="eyebrow-dot" /> SCORE ANTI-SPAM</div>
          <h1>Vérifiez votre e-mail avant l’envoi.</h1>
          <p>Le score se recalcule automatiquement pendant la saisie (après une courte pause). Il repère les signaux à risque et la configuration connue de votre domaine.</p>
        </div>
        <div className="heading-actions">
          <select
            className="button-secondary"
            style={{ paddingRight: 12 }}
            onChange={(e) => { if (e.target.value) loadTemplate(e.target.value); }}
            defaultValue=""
            aria-label="Charger un modèle Assurialis"
          >
            <option value="">Charger un modèle…</option>
            {BUILT_IN_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="spam-grid">
        {/* Form */}
        <form onSubmit={(e) => void runCheck(e)} className="card-surface spam-card">
          <div className="settings-card-head" style={{ marginBottom: 4 }}>
            <div>
              <span className="eyebrow text-teal">CONTENU À TESTER</span>
              <h2>Votre message</h2>
            </div>
            <Mail size={20} />
          </div>

          <div className="settings-form-grid">
            <div className="form-field">
              <label htmlFor="spam-from-name">Nom d’expéditeur</label>
              <input id="spam-from-name" value={fromName} onChange={(e) => setFromName(e.target.value)} />
            </div>
            <div className="form-field">
              <label htmlFor="spam-from-email">Adresse d’expédition</label>
              <input id="spam-from-email" type="email" value={fromEmail} onChange={(e) => setFromEmail(e.target.value)} placeholder="contact@assurialis.fr" />
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="spam-subject">Objet ({subject.length} caractères · idéal : 25–65)</label>
            <input id="spam-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex. Votre bilan assurance 2026" />
          </div>

          <div className="form-field">
            <label htmlFor="spam-preheader">Pré-en-tête ({preheader.length} caractères · idéal : 40–100)</label>
            <input id="spam-preheader" value={preheader} onChange={(e) => setPreheader(e.target.value)} placeholder="Complète l’objet dans la boîte de réception" />
          </div>

          <div className="form-field">
            <label htmlFor="spam-body">Corps du message (texte et liens HTTPS)</label>
            <textarea
              id="spam-body"
              rows={9}
              style={{ height: 'auto', padding: 13, lineHeight: 1.55 }}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
            />
          </div>

          <button type="submit" className="button-primary" disabled={loading}>
            {loading ? <LoaderCircle size={16} className="campaign-spin" /> : <Sparkles size={16} />}
            Actualiser l’analyse maintenant
          </button>
        </form>

        {/* Results */}
        <div className="spam-card card-surface">
          {result ? (
            <>
              <div className={`spam-score-hero score-${result.level}`}>
                <div className="spam-score-badge">
                  <strong>{result.score}</strong>
                  <span>/100 · {result.grade}</span>
                </div>
                <div className="spam-score-copy" style={{ flex: 1 }}>
                  <h2>
                    {result.level === 'excellent'
                      ? 'Excellent — Prêt à envoyer'
                      : result.level === 'good'
                        ? 'Bon score de délivrabilité'
                        : result.level === 'warning'
                          ? 'À optimiser avant l’envoi'
                          : 'Risque spam élevé'}
                  </h2>
                  <p>{result.summary}</p>
                </div>
              </div>

              {/* Inbox Preview */}
              <div className="inbox-preview">
                <div className="inbox-preview-bar">
                  <span>Aperçu boîte de réception (Gmail / Mobile)</span>
                  <span>À l’instant</span>
                </div>
                <div className="inbox-preview-row">
                  <strong>{fromName || 'Assurialis'} <span style={{ fontWeight: 500, color: '#566a82', fontSize: 12 }}>&lt;{fromEmail || 'expediteur@assurialis.fr'}&gt;</span></strong>
                  <span className="inbox-subject">{subject || '(Sans objet)'}</span>
                  <span className="inbox-preheader">{preheader || 'Aucun pré-en-tête défini — Gmail affichera les premiers mots du message.'}</span>
                </div>
              </div>

              {result.triggersFound.length > 0 && (
                <div>
                  <strong style={{ display: 'block', marginBottom: 6, color: '#0B2A5B', fontSize: 13 }}>
                    Mots / expressions déclencheurs détectés :
                  </strong>
                  <div className="spam-triggers">
                    {result.triggersFound.map((word) => (
                      <span key={word} className="trigger-chip">{word}</span>
                    ))}
                  </div>
                </div>
              )}

              <div className="spam-checks-list">
                {result.checks.map((item) => (
                  <div key={item.id} className={`spam-check-item chk-${item.status}`}>
                    {item.status === 'pass' ? (
                      <CheckCircle2 size={18} color="#158466" />
                    ) : item.status === 'warn' ? (
                      <AlertTriangle size={18} color="#c18116" />
                    ) : (
                      <XCircle size={18} color="#c43f48" />
                    )}
                    <div>
                      <strong>{item.category} · {item.label}</strong>
                      <small>{item.detail}</small>
                      {item.suggestion && (
                        <small style={{ color: '#0B2A5B', fontWeight: 600, marginTop: 3 }}>
                          Conseil : {item.suggestion}
                        </small>
                      )}
                    </div>
                    <span className="spam-pts">{item.impact === 0 ? 'OK' : `${item.impact} pts`}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="analytics-panel-empty">
              {loading ? <LoaderCircle size={20} className="campaign-spin" /> : <ShieldAlert size={20} />}
              <span>Analyse anti-spam en cours…</span>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#455972', fontSize: 12.5 }}>
            <ShieldCheck size={16} color="#0FA3B1" />
            <span>Analyse instantanée heuristique uniquement — ce n’est pas un test d’envoi réel ni une vérification en direct auprès de Gmail, Outlook ou des listes anti-spam. Complétez avec un test boîte de réception et Google Postmaster Tools.</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
