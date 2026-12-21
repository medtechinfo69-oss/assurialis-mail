'use client';

import Image from 'next/image';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import {
  Activity, ArrowRight, ArrowUpRight, AtSign, BarChart3, Check, ChevronRight,
  CircleAlert, CircleHelp, Clock3, Eye, FileUp, MailCheck,
  MousePointerClick, Pause, Play, Plus, RefreshCw, Send, ShieldAlert,
  Sparkles, UsersRound, Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDate } from '@/lib/utils';
import { LiveNumber, useLive } from '@/components/live/live-provider';
import {
  describeActivityActionFr,
  describeCampaignEventFr,
  formatRelativeTimeFr,
} from '@/lib/live-metrics';

export function DashboardClient() {
  const { live, loading, error, lastUpdatedAt, paused, setPaused, refresh, connected } = useLive();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyCampaignId, setBusyCampaignId] = useState<string | null>(null);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  // Keep relative timestamps ("Il y a 8 s") ticking accurately on screen.
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, []);

  async function handleManualRefresh() {
    setManualRefreshing(true);
    try {
      await refresh();
    } finally {
      setManualRefreshing(false);
    }
  }

  async function toggleCampaign(campaignId: string, action: 'pause' | 'resume') {
    setBusyCampaignId(campaignId);
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/actions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 202) {
        throw new Error(typeof payload.error === 'string' ? payload.error : 'Action impossible.');
      }
      toast.success(action === 'pause' ? 'Campagne mise en pause.' : 'Reprise lancée en temps réel.');
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action impossible.');
    } finally {
      setBusyCampaignId(null);
    }
  }

  const contacts = live?.contacts ?? { total: 0, active: 0, unsubscribed: 0, bounced: 0, complained: 0, flagged: 0, hotLeads: 0 };
  const smtp = live?.smtp ?? { count: 0, dailyCapacity: 0, sentToday: 0, remainingToday: 0, autoRotateSentToday: 0, envFromEmail: null, accounts: [] };
  const queue = live?.sendingQueue ?? {
    activeCampaignsCount: 0, pausedCampaignsCount: 0, totalRecipientsActive: 0,
    sentActive: 0, failedActive: 0, skippedActive: 0, pendingDeliveries: 0,
    inFlightDeliveries: 0, remainingActive: 0, sentLast60s: 0, etaMinutes: null,
  };
  const today = live?.today ?? { sent: 0, delivered: 0, opens: 0, clicks: 0, bounces: 0, complained: 0, unsubscribed: 0, failed: 0 };
  const sms = live?.sms ?? { campaignCount: 0, sentToday: 0, deliveredToday: 0, failedToday: 0, queued: 0, processing: 0, recentMessages: [] };
  const totals = live?.totals ?? { campaignCount: 0, templateCount: 0, domainCount: 0, sentAll: 0, failedAll: 0, skippedAll: 0, opensAll: 0, clicksAll: 0 };
  const latestImport = live?.imports.activeJob ?? live?.imports.latestImport ?? null;
  const activeCampaigns = (live?.campaigns ?? []).filter((c) => ['SENDING', 'SCHEDULED', 'PAUSED'].includes(c.status));
  const recentEvents = live?.recentEvents ?? [];
  const recentActivity = live?.recentActivity ?? [];
  const quotaPct = smtp.dailyCapacity > 0 ? Math.min(100, Math.round((smtp.sentToday / smtp.dailyCapacity) * 100)) : 0;

  const hasContacts = contacts.total > 0;
  const hasSmtp = smtp.count > 0;
  const hasCampaign = totals.campaignCount > 0;
  const checks = [
    { label: 'Configurer vos comptes d’envoi', detail: 'Ajoutez Gmail, Outlook, Mailjet ou Amazon SES', href: '/settings', done: hasSmtp, icon: AtSign },
    { label: 'Importer vos contacts', detail: 'Importer votre liste CSV ou Excel (consentements RGPD)', href: '/contacts/import', done: hasContacts, icon: FileUp },
    { label: 'Vérifier votre score anti-spam', detail: 'Optimiser votre objet et votre contenu pour éviter le spam', href: '/spam-checker', done: hasSmtp && hasContacts, icon: ShieldAlert },
    { label: 'Envoyer votre campagne', detail: 'Rotation automatique multi-comptes pour envoyer plus d’e-mails', href: '/campaigns', done: hasCampaign, icon: MailCheck },
  ];
  const completed = checks.filter((step) => step.done).length;

  const updatedLabel = lastUpdatedAt
    ? new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(lastUpdatedAt)
    : '—';

  const queueProcessed = Math.max(0, queue.totalRecipientsActive - queue.remainingActive);
  const queueProgressPct = queue.totalRecipientsActive > 0
    ? Math.min(100, Math.round((queueProcessed / queue.totalRecipientsActive) * 100))
    : 0;

  return (
    <motion.div className="page-wrap dashboard-page" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: 'easeOut' }}>
      {/* Hero Banner with live control bar */}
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
            <div className="eyebrow text-teal">
              <span className="eyebrow-dot" /> TABLEAU DE BORD EN TEMPS RÉEL
            </div>
            <h1>Bonjour, suivez votre espace en direct.</h1>
            <p>Suivez les campagnes e-mail et SMS, les files d’envoi, les livraisons et les interactions en temps réel.</p>
            <div className="dash-live-toolbar">
              <span className={`dash-live-pill ${connected ? 'is-live' : 'is-paused'}`}>
                <span className={`live-dot ${connected ? 'live-dot-pulse' : 'live-dot-muted'}`} />
                {error
                  ? error
                  : paused
                    ? 'Temps réel en pause'
                    : live?.hasActiveWork
                      ? 'En direct · cadence rapide (1,5 s)'
                      : 'En direct · synchro auto (5 s)'}
              </span>
              <span className="dash-live-time live-tabular">Màj : {updatedLabel}</span>
              <button type="button" className="dash-live-btn" onClick={() => setPaused(!paused)}>
                {paused ? <><Play size={13} /> Reprendre</> : <><Pause size={13} /> Pause</>}
              </button>
              <button type="button" className="dash-live-btn" onClick={() => void handleManualRefresh()} disabled={manualRefreshing}>
                <RefreshCw size={13} className={manualRefreshing ? 'campaign-spin' : ''} /> Actualiser
              </button>
            </div>
          </div>
        </div>
        <div className="heading-actions">
          <Link href="/contacts/import" className="button-secondary"><FileUp size={17} /> Importer</Link>
          <Link href="/campaigns" className="button-primary"><Plus size={18} /> Nouvelle campagne</Link>
        </div>
      </section>

      {/* Live Sending Queue Monitor — prominently shows 400 -> 399 -> ... countdown! */}
      {activeCampaigns.length > 0 && (
        <section className="dash-queue-panel card-surface" aria-live="polite">
          <div className="dash-queue-head">
            <div>
              <div className="eyebrow text-teal">
                <span className="live-dot live-dot-pulse" /> FILE D’ENVOI EN DIRECT
              </div>
              <h2>
                {queue.activeCampaignsCount > 0
                  ? 'Progression des envois en cours'
                  : 'Campagne(s) en pause'}
              </h2>
            </div>
            <div className="dash-queue-hero-counter">
              <span className="dash-queue-hero-label">Restants à envoyer</span>
              <strong className="dash-queue-hero-num">
                <LiveNumber value={queue.remainingActive} />
              </strong>
              <span className="dash-queue-hero-sub live-tabular">
                sur {queue.totalRecipientsActive.toLocaleString('fr-FR')} destinataires
              </span>
            </div>
          </div>

          <div className="dash-progress-track">
            <div className="dash-progress-fill" style={{ width: `${queueProgressPct}%` }} />
          </div>

          <div className="dash-queue-stats">
            <div><span>Envoyés</span><strong><LiveNumber value={queue.sentActive} /></strong></div>
            <div><span>En vol (SMTP)</span><strong><LiveNumber value={queue.inFlightDeliveries} /></strong></div>
            <div><span>Échecs</span><strong><LiveNumber value={queue.failedActive} /></strong></div>
            <div><span>Vitesse réelle</span><strong className="live-tabular">{queue.sentLast60s} / min</strong></div>
            <div><span>Fin estimée</span><strong className="live-tabular">{queue.etaMinutes === null ? '—' : queue.etaMinutes === 0 ? 'Terminé' : `~${queue.etaMinutes} min`}</strong></div>
            <div><span>Avancement</span><strong className="live-tabular">{queueProgressPct} %</strong></div>
          </div>

          <div className="dash-active-campaigns">
            {activeCampaigns.map((c) => (
              <div key={c.id} className="dash-active-row">
                <div className="dash-active-info">
                  <div className="dash-active-title">
                    <strong>{c.name}</strong>
                    <span className={`campaign-status campaign-status-${c.status === 'SENDING' ? 'active' : c.status === 'PAUSED' ? 'paused' : 'scheduled'}`}>
                      {c.status === 'SENDING' ? 'En cours' : c.status === 'PAUSED' ? 'En pause' : 'Programmée'}
                    </span>
                  </div>
                  <div className="dash-active-bar-wrap">
                    <div className="dash-mini-track">
                      <div className="dash-mini-fill" style={{ width: `${c.progressPct}%` }} />
                    </div>
                    <span className="live-tabular">
                      <strong><LiveNumber value={c.remainingCount} /></strong> restant{c.remainingCount > 1 ? 's' : ''} · <LiveNumber value={c.sentCount} /> / {c.totalRecipients.toLocaleString('fr-FR')} envoyé{c.sentCount > 1 ? 's' : ''} ({c.progressPct} %)
                    </span>
                  </div>
                  {c.lastError && <small className="dash-active-err">{c.lastError}</small>}
                </div>
                <div className="dash-active-actions">
                  {(c.status === 'SENDING' || c.status === 'SCHEDULED') && (
                    <button
                      type="button"
                      className="button-secondary button-small"
                      disabled={busyCampaignId === c.id}
                      onClick={() => void toggleCampaign(c.id, 'pause')}
                    >
                      <Pause size={13} /> Pause
                    </button>
                  )}
                  {c.status === 'PAUSED' && (
                    <button
                      type="button"
                      className="button-primary button-small"
                      disabled={busyCampaignId === c.id}
                      onClick={() => void toggleCampaign(c.id, 'resume')}
                    >
                      <Play size={13} /> Reprendre
                    </button>
                  )}
                  <Link href="/campaigns" className="button-secondary button-small">
                    Suivre <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Primary Real-Time KPIs */}
      <section className="dashboard-metrics">
        <MetricCard
          icon={Send}
          label="Restants en file"
          value={queue.remainingActive}
          note={queue.activeCampaignsCount > 0 ? `${queue.activeCampaignsCount} campagne(s) active(s) · ${queue.sentLast60s}/min` : 'Aucune campagne en cours d’envoi'}
          tint="teal"
          loading={loading}
          highlight={queue.remainingActive > 0}
        />
        <MetricCard
          icon={AtSign}
          label="Quota restant / jour"
          value={smtp.remainingToday}
          note={`${smtp.sentToday.toLocaleString('fr-FR')} envoyé(s) aujourd’hui sur ${smtp.dailyCapacity.toLocaleString('fr-FR')} (${smtp.count} SMTP)`}
          tint="gold"
          loading={loading}
        />
        <MetricCard
          icon={UsersRound}
          label="Contacts au total"
          value={contacts.total}
          note={`${contacts.active.toLocaleString('fr-FR')} actif(s) · ${contacts.total ? `${Math.round((contacts.active / contacts.total) * 100)} %` : '0 %'} exploitables`}
          tint="navy"
          loading={loading}
        />
        <MetricCard
          icon={Sparkles}
          label="Leads engagés"
          value={contacts.hotLeads}
          note="Score d’engagement ≥ 70"
          tint="violet"
          loading={loading}
        />
      </section>

      {/* Secondary Real-Time Today Telemetry */}
      <section className="dash-today-strip">
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-blue"><MailCheck size={16} /></span>
          <div>
            <strong><LiveNumber value={today.sent} /></strong>
            <small>E-mails envoyés aujourd’hui</small>
          </div>
        </div>
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-teal"><Eye size={16} /></span>
          <div>
            <strong><LiveNumber value={today.opens} /></strong>
            <small>Ouvertures aujourd’hui</small>
          </div>
        </div>
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-indigo"><MousePointerClick size={16} /></span>
          <div>
            <strong><LiveNumber value={today.clicks} /></strong>
            <small>Clics aujourd’hui</small>
          </div>
        </div>
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-amber"><CircleAlert size={16} /></span>
          <div>
            <strong><LiveNumber value={today.bounces + today.unsubscribed + today.failed} /></strong>
            <small>Rebonds / désinscr. / échecs e-mail</small>
          </div>
        </div>
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-blue"><Send size={16} /></span>
          <div><strong><LiveNumber value={sms.sentToday} /></strong><small>SMS acceptés aujourd’hui</small></div>
        </div>
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-teal"><Check size={16} /></span>
          <div><strong><LiveNumber value={sms.deliveredToday} /></strong><small>SMS livrés confirmés</small></div>
        </div>
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-indigo"><Clock3 size={16} /></span>
          <div><strong><LiveNumber value={sms.queued + sms.processing} /></strong><small>SMS en attente / traitement</small></div>
        </div>
        <div className="dash-mini-kpi card-surface">
          <span className="dash-mini-icon is-amber"><CircleAlert size={16} /></span>
          <div><strong><LiveNumber value={sms.failedToday} /></strong><small>Échecs SMS aujourd’hui</small></div>
        </div>
      </section>

      {/* Live Daily Quota & SMTP Accounts + Live Event Stream */}
      <section className="dash-realtime-grid">
        <div className="card-surface dash-panel">
          <div className="dash-panel-head">
            <div>
              <span className="eyebrow text-teal">CAPACITÉ EN DIRECT</span>
              <h2>Quotas SMTP du jour</h2>
            </div>
            <Link href="/settings" className="text-link">Gérer <ArrowUpRight size={15} /></Link>
          </div>

          <div className="dash-quota-overall">
            <div className="dash-quota-row-top">
              <strong>Global · {smtp.dailyCapacity.toLocaleString('fr-FR')} e-mails/j</strong>
              <span className="live-tabular">
                <b><LiveNumber value={smtp.remainingToday} /></b> restant{smtp.remainingToday > 1 ? 's' : ''} ({quotaPct} % utilisé)
              </span>
            </div>
            <div className="dash-progress-track">
              <div className={`dash-progress-fill ${quotaPct >= 90 ? 'is-danger' : quotaPct >= 70 ? 'is-warn' : ''}`} style={{ width: `${quotaPct}%` }} />
            </div>
          </div>

          <div className="dash-smtp-list">
            {smtp.accounts.map((acc) => {
              const pct = acc.dailyLimit > 0 ? Math.min(100, Math.round((acc.sentToday / acc.dailyLimit) * 100)) : 0;
              return (
                <div key={acc.id} className="dash-smtp-row">
                  <div className="dash-quota-row-top">
                    <span><strong>{acc.label}</strong> <small>{acc.fromEmail}</small></span>
                    <span className="live-tabular">
                      <b><LiveNumber value={acc.remainingToday} /></b> restants / {acc.dailyLimit}
                    </span>
                  </div>
                  <div className="dash-mini-track">
                    <div className={`dash-mini-fill ${pct >= 90 ? 'is-danger' : ''}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
            {smtp.envFromEmail && (
              <div className="dash-smtp-row">
                <div className="dash-quota-row-top">
                  <span><strong>SMTP principal (env)</strong> <small>{smtp.envFromEmail}</small></span>
                  <span className="live-tabular">
                    <b><LiveNumber value={Math.max(0, 400 - smtp.autoRotateSentToday)} /></b> restants / 400
                  </span>
                </div>
                <div className="dash-mini-track">
                  <div className="dash-mini-fill" style={{ width: `${Math.min(100, Math.round((smtp.autoRotateSentToday / 400) * 100))}%` }} />
                </div>
              </div>
            )}
            {!smtp.accounts.length && smtp.autoRotateSentToday > 0 && !smtp.envFromEmail && (
              <div className="dash-smtp-note">Rotation automatique : <strong className="live-tabular">{smtp.autoRotateSentToday}</strong> e-mail(s) envoyé(s) aujourd’hui.</div>
            )}
            {smtp.count === 0 && (
              <div className="dash-empty-inline">Aucun compte SMTP actif. <Link href="/settings">Ajouter un compte</Link></div>
            )}
          </div>

          <div className="dash-hourly-note">
            <Clock3 size={14} />
            <span className="live-tabular">
              Plafond horaire : <strong>{live?.deliverability.sentThisHour ?? 0}</strong> / {live?.deliverability.hourlyLimit ?? 100} utilisé(s) cette heure (<strong>{live?.deliverability.remainingThisHour ?? 100}</strong> restants).
            </span>
          </div>
        </div>

        <div className="card-surface dash-panel">
          <div className="dash-panel-head">
            <div>
              <span className="eyebrow text-teal">FLUX TEMPS RÉEL</span>
              <h2>Derniers événements e-mail</h2>
            </div>
            <Link href="/analytics" className="text-link">Analyses <ArrowUpRight size={15} /></Link>
          </div>
          {recentEvents.length > 0 ? (
            <div className="dash-event-feed">
              {recentEvents.slice(0, 7).map((ev) => (
                <div key={ev.id} className="dash-event-row">
                  <span className={`dash-ev-dot dash-ev-${ev.type.toLowerCase()}`}>
                    {ev.type === 'OPEN' ? <Eye size={13} /> : ev.type === 'CLICK' ? <MousePointerClick size={13} /> : ev.type === 'BOUNCED' || ev.type === 'COMPLAINED' || ev.type === 'FAILED' ? <CircleAlert size={13} /> : <Send size={13} />}
                  </span>
                  <div className="dash-ev-body">
                    <strong>{describeCampaignEventFr(ev.type)}</strong>
                    <span>{ev.contactName ? `${ev.contactName} · ` : ''}{ev.contactEmail} — <em>{ev.campaignName}</em></span>
                  </div>
                  <time className="live-tabular">{formatRelativeTimeFr(ev.occurredAt, nowMs)}</time>
                </div>
              ))}
            </div>
          ) : (
            <div className="dash-empty-inline">
              <Activity size={18} />
              <span>Aucun événement e-mail enregistré pour le moment. Les vrais envois, ouvertures et clics apparaîtront ici en direct.</span>
            </div>
          )}
        </div>
      </section>

      <section className="dash-realtime-grid dash-sms-realtime">
        <div className="card-surface dash-panel">
          <div className="dash-panel-head">
            <div><span className="eyebrow text-teal">SMS · FLUX TEMPS RÉEL</span><h2>Activité SMS récente</h2></div>
            <Link href="/analytics#sms" className="text-link">Analyses SMS <ArrowUpRight size={15} /></Link>
          </div>
          <div className="dash-sms-summary">
            <span>{sms.campaignCount.toLocaleString('fr-FR')} campagne(s)</span>
            <span>{sms.queued.toLocaleString('fr-FR')} en file</span>
            <span>{sms.failedToday.toLocaleString('fr-FR')} échec(s) aujourd’hui</span>
          </div>
          {sms.recentMessages.length ? <div className="dash-event-feed">
            {sms.recentMessages.slice(0, 6).map((item) => (
              <div key={item.id} className="dash-event-row">
                <span className={`dash-ev-dot ${item.status === 'DELIVERED' ? 'dash-ev-open' : item.status === 'FAILED' || item.status === 'UNDELIVERED' ? 'dash-ev-failed' : 'dash-ev-sent'}`}>
                  {item.status === 'DELIVERED' ? <Check size={13} /> : item.status === 'FAILED' || item.status === 'UNDELIVERED' ? <CircleAlert size={13} /> : <Send size={13} />}
                </span>
                <div className="dash-ev-body">
                  <strong>{item.status === 'DELIVERED' ? 'Livraison confirmée' : item.status === 'SENT' ? 'Accepté par SMS.to' : item.status === 'FAILED' ? 'Échec d’envoi' : item.status === 'UNDELIVERED' ? 'Non remis' : item.status === 'PROCESSING' ? 'En cours de traitement' : 'En file d’attente'}</strong>
                  <span>{item.maskedPhone} — <em>{item.campaignName}</em>{item.lastError ? ` · ${item.lastError}` : ''}</span>
                </div>
                <time className="live-tabular">{formatRelativeTimeFr(item.updatedAt, nowMs)}</time>
              </div>
            ))}
          </div> : <div className="dash-empty-inline"><Activity size={18} /><span>Aucun SMS à afficher pour le moment. Les statuts acceptés et livrés apparaîtront ici.</span></div>}
        </div>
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
            <span className="live-tabular">{live ? `${live.automations.active} active(s) · ${live.automations.totalSubmissions} inscription(s)` : 'Bienvenue, relances et formulaires RGPD'}</span>
          </div>
          <ArrowUpRight size={18} className="quick-arrow" />
        </Link>
        <Link href="/analytics" className="quick-module card-surface">
          <span className="quick-icon q-navy"><BarChart3 size={21} /></span>
          <div>
            <strong>Analyses & rapports</strong>
            <span className="live-tabular">{live ? `${totals.sentAll.toLocaleString('fr-FR')} envoyés · ${totals.opensAll.toLocaleString('fr-FR')} ouv. · ${totals.clicksAll.toLocaleString('fr-FR')} clics` : 'Taux d’ouverture, clics, Excel & PDF'}</span>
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
          <div className="card-surface dash-panel">
            <div className="dash-panel-head">
              <div>
                <span className="eyebrow text-teal">JOURNAL EN DIRECT</span>
                <h2>Activité récente</h2>
              </div>
              <Link href="/automations" className="text-link">Voir tout <ArrowUpRight size={14} /></Link>
            </div>
            {recentActivity.length > 0 ? (
              <div className="dash-activity-list">
                {recentActivity.slice(0, 6).map((log) => (
                  <div key={log.id} className="dash-activity-row">
                    <div>
                      <strong>{describeActivityActionFr(log.action)}</strong>
                      <small>{log.actor}</small>
                    </div>
                    <time className="live-tabular">{formatRelativeTimeFr(log.createdAt, nowMs)}</time>
                  </div>
                ))}
              </div>
            ) : (
              <div className="dash-empty-inline">Aucune activité enregistrée.</div>
            )}
          </div>

          <div className="latest-import card-surface">
            <div className="latest-heading">
              <div className="latest-icon"><FileUp size={18} /></div>
              <strong>Dernier import</strong>
              <Link href="/contacts/import" aria-label="Importer des contacts"><ArrowRight size={17} /></Link>
            </div>
            {loading ? (
              <div className="skeleton skeleton-line" />
            ) : latestImport ? (
              <div className="latest-import-detail">
                <span>{latestImport.originalName}</span>
                <small className="live-tabular">
                  {latestImport.status === 'COMPLETED'
                    ? `Import terminé (${latestImport.importedCount} ajouté(s))`
                    : latestImport.status === 'PROCESSING' || latestImport.status === 'PREPARING'
                      ? `En cours · ${latestImport.processedRows}/${latestImport.totalRows} lignes`
                      : latestImport.status === 'FAILED'
                        ? 'Import échoué'
                        : 'En attente'} · {formatDate(latestImport.createdAt)}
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
        <span>Données 100 % réelles issues de PostgreSQL — aucun chiffre simulé. Vos identifiants SMTP sont chiffrés côté serveur.</span>
        <Link href="/settings">Gérer mes comptes d’envoi <ArrowRight size={14} /></Link>
      </div>
    </motion.div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  note,
  tint,
  loading,
  highlight = false,
}: {
  icon: typeof UsersRound;
  label: string;
  value: number;
  note: string;
  tint: string;
  loading: boolean;
  highlight?: boolean;
}) {
  return (
    <article className={`metric-card card-surface${highlight ? ' metric-card-live' : ''}`}>
      <div className="metric-top">
        <span className={`metric-icon metric-${tint}`}><Icon size={21} /></span>
        {highlight ? <span className="metric-live-tag"><span className="live-dot live-dot-pulse" /> LIVE</span> : <span className="metric-dots">•••</span>}
      </div>
      <div className="metric-value">
        {loading ? <span className="skeleton skeleton-number" /> : <LiveNumber value={value} />}
      </div>
      <div className="metric-label">{label}</div>
      <div className="metric-note live-tabular">{note}</div>
    </article>
  );
}
