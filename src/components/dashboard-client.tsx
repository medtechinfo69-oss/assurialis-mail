'use client';

import Image from 'next/image';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import {
  ArrowRight, ArrowUpRight, AtSign, BarChart3, Check, ChevronRight,
  CircleHelp, FileUp, HeartHandshake, MailCheck, Plus, ShieldAlert,
  Sparkles, UsersRound, Zap,
} from 'lucide-react';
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

const initialStats: Stats = {
  total: 0, active: 0, unsubscribed: 0, bounced: 0, complained: 0,
  flagged: 0, hotLeads: 0, domainCount: 0, verifiedDomainCount: 0, campaignCount: 0, latestImport: null,
};

export function DashboardClient() {
  const [stats, setStats] = useState<Stats>(initialStats);
  const [smtpSummary, setSmtpSummary] = useState<{ count: number; capacity: number }>({ count: 0, capacity: 0 });
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    fetch('/api/contacts/stats')
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then(setStats)
      .catch(() => {})
      .finally(() => setLoading(false));
    fetch('/api/settings/smtp')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!payload) return;
        const enabled = (Array.isArray(payload.accounts) ? payload.accounts : []).filter((a: { isEnabled?: boolean }) => a.isEnabled);
        const envReady = Boolean(payload.envStatus?.smtpReady);
        const envEmail = payload.envStatus?.fromEmail;
        const envExtra = envReady && !enabled.some((a: { fromEmail?: string }) => a.fromEmail === envEmail) ? 1 : 0;
        const cap = enabled.reduce((s: number, a: { dailyLimit?: number }) => s + (Number(a.dailyLimit) || 0), 0) + (envExtra ? 400 : 0);
        setSmtpSummary({ count: enabled.length + envExtra, capacity: cap });
      })
      .catch(() => {});
  }, []);

  const hasContacts = stats.total > 0;
  const hasSmtp = smtpSummary.count > 0;
  const hasCampaign = (stats.campaignCount ?? 0) > 0;
  const checks = [
    { label: 'Configurer vos comptes d’envoi', detail: 'Ajoutez Gmail, Outlook, Yahoo ou Brevo — aucun domaine requis', href: '/settings', done: hasSmtp, icon: AtSign },
    { label: 'Importer vos contacts', detail: 'Importer votre liste CSV ou Excel (consentements RGPD)', href: '/contacts/import', done: hasContacts, icon: FileUp },
    { label: 'Vérifier votre score anti-spam', detail: 'Optimiser votre objet et votre contenu pour éviter le spam', href: '/spam-checker', done: hasSmtp && hasContacts, icon: ShieldAlert },
    { label: 'Envoyer votre campagne', detail: 'Rotation automatique multi-comptes pour envoyer plus d’e-mails', href: '/campaigns', done: hasCampaign, icon: MailCheck },
  ];
  const completed = checks.filter((step) => step.done).length;

  return (
    <motion.div className="page-wrap dashboard-page" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }}>
      {/* Prominent Branded Hero Banner with full crisp Assurialis logo */}
      <section className="dashboard-hero-banner card-surface">
        <div className="dashboard-hero-left">
          <div className="dashboard-logo-showcase">
            <Image
              src="/assurialis-logo.jpg"
              alt="Assurialis — L’assurance en toute confiance"
              width={420}
              height={280}
              priority
            />
          </div>
          <div className="dashboard-hero-copy">
            <div className="eyebrow text-teal"><span className="eyebrow-dot" /> VOTRE ESPACE ASSURIALIS</div>
            <h1>Bonjour, bienvenue sur votre espace e-mail.</h1>
            <p>Pilotez vos contacts, campagnes, score anti-spam, automatisations et analyses en toute confiance.</p>
          </div>
        </div>
        <div className="heading-actions">
          <Link href="/contacts/import" className="button-secondary"><FileUp size={17} /> Importer</Link>
          <Link href="/contacts?new=1" className="button-primary"><Plus size={18} /> Ajouter un contact</Link>
        </div>
      </section>

      <section className="dashboard-metrics">
        <MetricCard icon={UsersRound} label="Contacts au total" value={stats.total} note="Dans votre base RGPD" tint="navy" loading={loading} />
        <MetricCard icon={HeartHandshake} label="Contacts actifs" value={stats.active} note={stats.total ? `${Math.round((stats.active / stats.total) * 100)} % de votre base` : 'Prêts à recevoir vos messages'} tint="teal" loading={loading} />
        <MetricCard icon={AtSign} label="Capacité / jour" value={smtpSummary.capacity} note={`${smtpSummary.count} compte(s) d’envoi actif(s)`} tint="gold" loading={loading} />
        <MetricCard icon={Sparkles} label="Leads engagés" value={stats.hotLeads} note="Score d’engagement élevé" tint="violet" loading={loading} />
      </section>

      {/* Quick Action Modules */}
      <section className="dashboard-quick-grid">
        <Link href="/spam-checker" className="quick-module card-surface">
          <span className="quick-icon q-amber"><ShieldAlert size={21} /></span>
          <div>
            <strong>Vérificateur anti-spam</strong>
            <span>Analysez votre objet et contenu avant envoi</span>
          </div>
          <ArrowUpRight size={18} className="quick-arrow" />
        </Link>
        <Link href="/automations" className="quick-module card-surface">
          <span className="quick-icon q-teal"><Zap size={21} /></span>
          <div>
            <strong>Automatisations & formulaires</strong>
            <span>Bienvenue, relances et formulaires RGPD</span>
          </div>
          <ArrowUpRight size={18} className="quick-arrow" />
        </Link>
        <Link href="/analytics" className="quick-module card-surface">
          <span className="quick-icon q-navy"><BarChart3 size={21} /></span>
          <div>
            <strong>Analyses & rapports</strong>
            <span>Taux d’ouverture, clics, Excel & PDF</span>
          </div>
          <ArrowUpRight size={18} className="quick-arrow" />
        </Link>
      </section>

      <section className="dashboard-grid">
        <div className="onboarding-card card-surface">
          <div className="section-header">
            <div>
              <span className="eyebrow text-teal">BIEN DÉMARRER</span>
              <h2>Votre espace, étape par étape</h2>
              <p>Suivez ces étapes pour lancer vos campagnes dans les meilleures conditions.</p>
            </div>
            <div className="progress-ring" style={{ '--progress': `${completed * 25}%` } as React.CSSProperties}>
              <span>{completed}<small>/4</small></span>
            </div>
          </div>
          <div className="onboarding-steps">
            {checks.map((step, index) => {
              const Icon = step.icon;
              return (
                <Link href={step.href} key={step.label} className={`onboarding-step ${step.done ? 'step-done' : ''}`}>
                  <div className={`step-number ${step.done ? 'step-number-done' : ''}`}>
                    {step.done ? <Check size={16} /> : String(index + 1).padStart(2, '0')}
                  </div>
                  <div className="step-icon"><Icon size={18} /></div>
                  <div className="step-copy">
                    <strong>{step.label}</strong>
                    <span>{step.detail}</span>
                  </div>
                  <ChevronRight size={18} className="step-arrow" />
                </Link>
              );
            })}
          </div>
        </div>

        <div className="side-stack">
          <div className="campaign-teaser card-surface">
            <div className="teaser-top">
              <span className="teaser-icon"><MailCheck size={20} /></span>
              <span className="badge-draft">Phases 1–7 actives</span>
            </div>
            <h3>Plateforme complète prête à l’emploi.</h3>
            <p>Multi-expéditeurs SMTP, vérification anti-spam, automatisations, formulaires RGPD et analyses complètes.</p>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <Link href="/analytics" className="text-link">Ouvrir les analyses <ArrowUpRight size={16} /></Link>
              <Link href="/campaigns" className="text-link">Campagnes <ArrowUpRight size={16} /></Link>
            </div>
            <div className="teaser-decoration"><span /><span /><span /></div>
          </div>

          <div className="latest-import card-surface">
            <div className="latest-heading">
              <div className="latest-icon"><FileUp size={18} /></div>
              <strong>Dernier import</strong>
              <Link href="/contacts/import" aria-label="Importer des contacts"><ArrowRight size={17} /></Link>
            </div>
            {loading ? (
              <div className="skeleton skeleton-line" />
            ) : stats.latestImport ? (
              <div className="latest-import-detail">
                <span>{stats.latestImport.originalName}</span>
                <small>
                  {stats.latestImport.status === 'COMPLETED'
                    ? 'Import terminé'
                    : stats.latestImport.status === 'PROCESSING'
                      ? `${stats.latestImport.processedRows}/${stats.latestImport.totalRows} lignes traitées`
                      : 'En attente'} · {formatDate(stats.latestImport.createdAt)}
                </small>
              </div>
            ) : (
              <div className="latest-empty">
                <span>Aucun import pour le moment.</span>
                <Link href="/contacts/import">Importer une liste</Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="dashboard-footnote">
        <span className="footnote-icon"><CircleHelp size={17} /></span>
        <span>Votre espace est privé et chiffré. Vos identifiants SMTP et fichiers d’import sont protégés côté serveur.</span>
        <Link href="/settings">Gérer mes comptes d’envoi <ArrowRight size={14} /></Link>
      </div>
    </motion.div>
  );
}

function MetricCard({ icon: Icon, label, value, note, tint, loading }: { icon: typeof UsersRound; label: string; value: number; note: string; tint: string; loading: boolean }) {
  return (
    <article className="metric-card card-surface">
      <div className="metric-top">
        <span className={`metric-icon metric-${tint}`}><Icon size={21} /></span>
        <span className="metric-dots">•••</span>
      </div>
      <div className="metric-value">{loading ? <span className="skeleton skeleton-number" /> : value.toLocaleString('fr-FR')}</div>
      <div className="metric-label">{label}</div>
      <div className="metric-note">{note}</div>
    </article>
  );
}
