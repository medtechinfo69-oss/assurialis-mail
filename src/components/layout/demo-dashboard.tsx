'use client';

import Link from 'next/link';
import { ArrowRight, ArrowUpRight, AtSign, Check, FileUp, HeartHandshake, MailCheck, Plus, ShieldCheck, Sparkles, UsersRound } from 'lucide-react';

export function DemoDashboard() {
  const metrics = [
    { label: 'Contacts au total', value: '2 486', note: '+ 12 % ce mois-ci', icon: UsersRound, tint: 'navy' },
    { label: 'Contacts actifs', value: '2 312', note: '93 % de votre base', icon: HeartHandshake, tint: 'teal' },
    { label: 'Leads engagés', value: '184', note: 'Score d’engagement élevé', icon: Sparkles, tint: 'gold' },
    { label: 'À vérifier', value: '28', note: 'Adresses de rôle signalées', icon: ShieldCheck, tint: 'violet' },
  ];
  const steps = [
    { label: 'Ajouter votre domaine', detail: 'Préparer votre identité d’envoi', icon: AtSign, done: true },
    { label: 'Vérifier vos DNS', detail: 'SPF, DKIM et DMARC', icon: ShieldCheck, done: true },
    { label: 'Importer vos contacts', detail: 'Commencer avec votre première liste', icon: FileUp, done: true },
    { label: 'Créer une campagne', detail: 'Votre premier message Assurialis', icon: MailCheck, done: false },
  ];
  return <div className="page-wrap animate-fade-in">
    <div className="preview-ribbon"><Sparkles size={15} /> Mode aperçu · données de démonstration · non connectées à une base réelle</div>
    <div className="page-heading dashboard-heading"><div><div className="eyebrow text-teal"><span className="eyebrow-dot" /> VOTRE ESPACE ASSURIALIS</div><h1>Bonjour, bienvenue.</h1><p>Un aperçu clair de votre espace de communication client.</p></div><div className="heading-actions"><Link href="/contacts/import" className="button-secondary"><FileUp size={16} /> Importer</Link><Link href="/contacts?new=1" className="button-primary"><Plus size={17} /> Ajouter un contact</Link></div></div>
    <section className="dashboard-metrics">{metrics.map(({ label, value, note, icon: Icon, tint }) => <article className="metric-card card-surface" key={label}><div className="metric-top"><span className={`metric-icon metric-${tint}`}><Icon size={19} /></span><span className="metric-dots">•••</span></div><div className="metric-value">{value}</div><div className="metric-label">{label}</div><div className="metric-note">{note}</div></article>)}</section>
    <section className="dashboard-grid"><div className="onboarding-card card-surface"><div className="section-header"><div><span className="eyebrow text-teal">BIEN DÉMARRER</span><h2>Votre espace, étape par étape</h2><p>Quelques étapes pour lancer votre première campagne en confiance.</p></div><div className="progress-ring" style={{ '--progress': '75%' } as React.CSSProperties}><span>3<small>/4</small></span></div></div><div className="onboarding-steps">{steps.map((step, index) => { const Icon = step.icon; return <div key={step.label} className={`onboarding-step ${step.done ? 'step-done' : ''}`}><div className={`step-number ${step.done ? 'step-number-done' : ''}`}>{step.done ? <Check size={15} /> : `0${index + 1}`}</div><div className="step-icon"><Icon size={17} /></div><div className="step-copy"><strong>{step.label}</strong><span>{step.detail}</span></div><ArrowRight size={16} className="step-arrow" /></div>; })}</div></div><div className="side-stack"><div className="campaign-teaser card-surface"><div className="teaser-top"><span className="teaser-icon"><MailCheck size={18} /></span><span className="badge-draft">Bientôt</span></div><h3>Vos campagnes prennent forme.</h3><p>Après l’import, construisez des communications utiles, cohérentes et conformes.</p><span className="text-link">Découvrir la suite <ArrowUpRight size={15} /></span><div className="teaser-decoration"><span /><span /><span /></div></div><div className="latest-import card-surface"><div className="latest-heading"><div className="latest-icon"><FileUp size={17} /></div><strong>Dernier import</strong><span className="latest-status">Terminé</span></div><div className="latest-import-detail"><span>clients_sousse_2026.xlsx</span><small>1 248 contacts importés · Aujourd’hui à 09:42</small></div></div></div></section>
    <div className="dashboard-footnote"><span className="footnote-icon"><ShieldCheck size={15} /></span><span>Vos données d’import sont chiffrées avant leur dépôt dans le stockage.</span></div>
  </div>;
}
