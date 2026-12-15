'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { ArrowRight, ArrowUpRight, AtSign, Check, ChevronRight, CircleHelp, FileUp, HeartHandshake, MailCheck, Plus, ShieldCheck, Sparkles, UsersRound } from 'lucide-react';
import { formatDate } from '@/lib/utils';

type Stats = {
  total: number;
  active: number;
  unsubscribed: number;
  bounced: number;
  complained: number;
  flagged: number;
  hotLeads: number;
  domainCount?: number;
  verifiedDomainCount?: number;
  campaignCount?: number;
  latestImport: null | { id: string; originalName: string; status: string; totalRows: number; processedRows: number; createdAt: string };
};

const initialStats: Stats = { total: 0, active: 0, unsubscribed: 0, bounced: 0, complained: 0, flagged: 0, hotLeads: 0, domainCount: 0, verifiedDomainCount: 0, campaignCount: 0, latestImport: null };

export function DashboardClient() {
  const [stats, setStats] = useState<Stats>(initialStats);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetch('/api/contacts/stats').then((res) => res.ok ? res.json() : Promise.reject()).then(setStats).catch(() => {}).finally(() => setLoading(false));
  }, []);
  const hasContacts = stats.total > 0;
  const hasDomain = (stats.domainCount ?? 0) > 0;
  const hasVerifiedDomain = (stats.verifiedDomainCount ?? 0) > 0;
  const hasCampaign = (stats.campaignCount ?? 0) > 0;
  const checks = [
    { label: 'Ajouter votre domaine', detail: 'Préparer votre identité d’envoi', href: '/domains', done: hasDomain, icon: AtSign },
    { label: 'Vérifier vos DNS', detail: 'SPF, DKIM et DMARC', href: '/domains', done: hasVerifiedDomain, icon: ShieldCheck },
    { label: 'Importer vos contacts', detail: 'Commencer avec votre première liste', href: '/contacts/import', done: hasContacts, icon: FileUp },
    { label: 'Préparer une campagne', detail: 'Choisir un modèle et une audience consentie', href: '/campaigns', done: hasCampaign, icon: MailCheck },
  ];
  const completed = checks.filter((step) => step.done).length;

  return (
    <motion.div className="page-wrap" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }}>
      <div className="page-heading dashboard-heading">
        <div><div className="eyebrow text-teal"><span className="eyebrow-dot" /> VOTRE ESPACE ASSURIALIS</div><h1>Bonjour, bienvenue.</h1><p>Un aperçu clair de votre espace de communication client.</p></div>
        <div className="heading-actions"><Link href="/contacts/import" className="button-secondary"><FileUp size={16} /> Importer</Link><Link href="/contacts?new=1" className="button-primary"><Plus size={17} /> Ajouter un contact</Link></div>
      </div>
      <section className="dashboard-metrics">
        <MetricCard icon={UsersRound} label="Contacts au total" value={stats.total} note="Dans votre base" tint="navy" loading={loading} />
        <MetricCard icon={HeartHandshake} label="Contacts actifs" value={stats.active} note={stats.total ? `${Math.round(stats.active / stats.total * 100)} % de votre base` : 'Prêts à recevoir vos actualités'} tint="teal" loading={loading} />
        <MetricCard icon={Sparkles} label="Leads engagés" value={stats.hotLeads} note="Score d’engagement élevé" tint="gold" loading={loading} />
        <MetricCard icon={ShieldCheck} label="À vérifier" value={stats.flagged} note="Adresses de rôle signalées" tint="violet" loading={loading} />
      </section>
      <section className="dashboard-grid">
        <div className="onboarding-card card-surface">
          <div className="section-header"><div><span className="eyebrow text-teal">BIEN DÉMARRER</span><h2>Votre espace, étape par étape</h2><p>Quelques étapes pour lancer votre première campagne en confiance.</p></div><div className="progress-ring" style={{ '--progress': `${completed * 25}%` } as React.CSSProperties}><span>{completed}<small>/4</small></span></div></div>
          <div className="onboarding-steps">
            {checks.map((step, index) => {
              const Icon = step.icon;
              return <Link href={step.href} key={step.label} className={`onboarding-step ${step.done ? 'step-done' : ''}`}>
                <div className={`step-number ${step.done ? 'step-number-done' : ''}`}>{step.done ? <Check size={15} /> : String(index + 1).padStart(2, '0')}</div>
                <div className="step-icon"><Icon size={17} /></div>
                <div className="step-copy"><strong>{step.label}</strong><span>{step.detail}</span></div>
                <ChevronRight size={17} className="step-arrow" />
              </Link>;
            })}
          </div>
        </div>
        <div className="side-stack">
          <div className="campaign-teaser card-surface">
            <div className="teaser-top"><span className="teaser-icon"><MailCheck size={18} /></span><span className="badge-draft">Phase 5</span></div>
            <h3>Vos résultats, en clair.</h3><p>Analysez vos taux d’ouverture, clics, CTOR, appareils, liens chauds et la chronologie de chaque contact.</p>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <Link href="/analytics" className="text-link">Ouvrir les analyses <ArrowUpRight size={15} /></Link>
              <Link href="/campaigns" className="text-link" style={{ opacity: 0.85 }}>Campagnes <ArrowUpRight size={15} /></Link>
            </div>
            <div className="teaser-decoration"><span /><span /><span /></div>
          </div>
          <div className="latest-import card-surface">
            <div className="latest-heading"><div className="latest-icon"><FileUp size={17} /></div><strong>Dernier import</strong><Link href="/contacts/import" aria-label="Importer des contacts"><ArrowRight size={15} /></Link></div>
            {loading ? <div className="skeleton skeleton-line" /> : stats.latestImport ? <div className="latest-import-detail"><span>{stats.latestImport.originalName}</span><small>{stats.latestImport.status === 'COMPLETED' ? 'Import terminé' : stats.latestImport.status === 'PROCESSING' ? `${stats.latestImport.processedRows}/${stats.latestImport.totalRows} lignes traitées` : 'En attente'} · {formatDate(stats.latestImport.createdAt)}</small></div> : <div className="latest-empty"><span>Aucun import pour le moment.</span><Link href="/contacts/import">Importer une liste</Link></div>}
          </div>
        </div>
      </section>
      <div className="dashboard-footnote"><span className="footnote-icon"><CircleHelp size={15} /></span><span>Votre espace est privé. Vos données d’import sont chiffrées avant leur dépôt dans le stockage.</span><Link href="/settings">En savoir plus</Link></div>
    </motion.div>
  );
}

function MetricCard({ icon: Icon, label, value, note, tint, loading }: { icon: typeof UsersRound; label: string; value: number; note: string; tint: string; loading: boolean }) {
  return <article className="metric-card card-surface"><div className="metric-top"><span className={`metric-icon metric-${tint}`}><Icon size={19} /></span><span className="metric-dots">•••</span></div><div className="metric-value">{loading ? <span className="skeleton skeleton-number" /> : value.toLocaleString('fr-FR')}</div><div className="metric-label">{label}</div><div className="metric-note">{note}</div></article>;
}
